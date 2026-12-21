'use strict';

const nodemailer = require('nodemailer');
const env = require('../config/env');
const logger = require('../utils/logger');
const ApiError = require('../utils/ApiError');
const { parsePagination, buildMeta } = require('../utils/pagination');
const { Notification } = require('../models');

let transporter = null;
const sentOutbox = []; // Captured in test mode for assertions

function getTransporter() {
  if (transporter) return transporter;
  transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
  });
  return transporter;
}

/**
 * Queues an email after transaction commit and retries up to 3 times with
 * backoff; failures are logged and never block the caller (workflow.md §9).
 */
function enqueueEmail({ to, subject, text, html }) {
  const message = { from: env.MAIL_FROM, to, subject, text, html };

  if (env.NODE_ENV === 'test') {
    sentOutbox.push(message);
    return Promise.resolve(message);
  }

  const attemptSend = async (attempt = 1) => {
    try {
      await getTransporter().sendMail(message);
      logger.info({ subject, attempt }, 'Email sent');
    } catch (err) {
      logger.warn({ err, subject, attempt }, 'Email send failed');
      if (attempt < 3) {
        const delayMs = attempt * 500;
        setTimeout(() => attemptSend(attempt + 1), delayMs).unref();
      } else {
        logger.error({ err, subject }, 'Email permanently failed after 3 attempts');
      }
    }
  };

  setImmediate(() => attemptSend(1));
  return Promise.resolve(message);
}

function getTestOutbox() {
  return sentOutbox;
}

function clearTestOutbox() {
  sentOutbox.length = 0;
}

async function sendAccountCreatedEmail({ email, display_name, tempPassword }) {
  return enqueueEmail({
    to: email,
    subject: 'Your ESG Management System account',
    text: `Hello ${display_name},\n\nYour account has been created.\nSign in at: ${env.CLIENT_URL}/login\nTemporary password: ${tempPassword}\n\nYou will be asked to change your password on first sign-in.`,
  });
}

async function sendPasswordResetEmail({ email, display_name, token }) {
  const link = `${env.CLIENT_URL}/reset-password?token=${encodeURIComponent(token)}`;
  return enqueueEmail({
    to: email,
    subject: 'Reset your ESG Management System password',
    text: `Hello ${display_name},\n\nUse the link below within 30 minutes to reset your password:\n${link}\n\nIf you did not request this, you can ignore this email.`,
  });
}

async function sendAssignmentEmail({ email, display_name, roleLabel, period_name, period_end_date, kpis }) {
  const list = kpis.map((k) => `- ${k.kpi_code}: ${k.kpi_name}`).join('\n');
  const due = period_end_date ? new Date(period_end_date).toISOString().slice(0, 10) : '';
  return enqueueEmail({
    to: email,
    subject: `[ESG] Assigned as ${roleLabel} for ${period_name}`,
    text: `Hello ${display_name},\n\nYou have been assigned as ${roleLabel} for period "${period_name}" (due ${due}):\n${list}\n\nOpen: ${env.CLIENT_URL}`,
  });
}

async function sendTransitionEmail({ to, subject, body }) {
  return enqueueEmail({ to, subject, text: body });
}

// ---------------------------------------------------------------------------
// In-app notifications (persistent, per-user & org-scoped)
// ---------------------------------------------------------------------------

function mapNotification(doc) {
  return {
    id: String(doc._id),
    _id: doc._id,
    type: doc.type,
    title: doc.title,
    message: doc.message,
    link: doc.link || null,
    entity_name: doc.entity_name || null,
    entity_id: doc.entity_id ? String(doc.entity_id) : null,
    is_read: Boolean(doc.is_read),
    read_at: doc.read_at || null,
    created_at: doc.created_at,
    actor:
      doc.actor_user_id && typeof doc.actor_user_id === 'object' && doc.actor_user_id.display_name
        ? { id: String(doc.actor_user_id._id), display_name: doc.actor_user_id.display_name }
        : null,
  };
}

/**
 * Persists a single in-app notification. Failures are logged and never block
 * the caller, matching the post-commit reliability guarantee of email delivery.
 */
async function createNotification(payload) {
  if (!payload || !payload.organization_id || !payload.user_id) return null;
  try {
    const doc = await Notification.create({
      organization_id: payload.organization_id,
      user_id: payload.user_id,
      actor_user_id: payload.actor_user_id || null,
      type: payload.type,
      title: String(payload.title || '').slice(0, 200),
      message: String(payload.message || '').slice(0, 1000),
      link: payload.link ? String(payload.link).slice(0, 500) : null,
      entity_name: payload.entity_name || null,
      entity_id: payload.entity_id || null,
    });
    return mapNotification(doc.toJSON());
  } catch (err) {
    logger.warn({ err, type: payload.type, user_id: payload.user_id }, 'In-app notification creation failed');
    return null;
  }
}

async function createNotifications(items) {
  const valid = (items || []).filter((p) => p && p.organization_id && p.user_id);
  if (!valid.length) return [];
  try {
    const docs = await Notification.insertMany(
      valid.map((p) => ({
        organization_id: p.organization_id,
        user_id: p.user_id,
        actor_user_id: p.actor_user_id || null,
        type: p.type,
        title: String(p.title || '').slice(0, 200),
        message: String(p.message || '').slice(0, 1000),
        link: p.link ? String(p.link).slice(0, 500) : null,
        entity_name: p.entity_name || null,
        entity_id: p.entity_id || null,
      })),
      { ordered: false },
    );
    return docs.map((d) => mapNotification(d.toJSON()));
  } catch (err) {
    logger.warn({ err, count: valid.length }, 'Batch in-app notification creation failed');
    return [];
  }
}

async function listNotifications(actor, query = {}) {
  const { page, limit, skip } = parsePagination(query, {
    defaultSort: '-created_at',
    allowedSort: ['created_at', 'is_read'],
  });
  const baseScope = { organization_id: actor.organization_id, user_id: actor.id };
  const filter = { ...baseScope };
  if (query.is_read === true || query.is_read === 'true') filter.is_read = true;
  if (query.is_read === false || query.is_read === 'false') filter.is_read = false;
  if (query.type) filter.type = query.type;

  const [rows, total, unreadCount] = await Promise.all([
    Notification.find(filter)
      .sort({ created_at: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate('actor_user_id', 'display_name')
      .lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ ...baseScope, is_read: false }),
  ]);

  return {
    data: rows.map(mapNotification),
    meta: { ...buildMeta({ page, limit }, total), unread_count: unreadCount },
  };
}

async function getUnreadCount(actor) {
  const unread_count = await Notification.countDocuments({
    organization_id: actor.organization_id,
    user_id: actor.id,
    is_read: false,
  });
  return { unread_count };
}

async function markAsRead(actor, id) {
  const doc = await Notification.findOneAndUpdate(
    { _id: id, organization_id: actor.organization_id, user_id: actor.id },
    { $set: { is_read: true, read_at: new Date() } },
    { new: true },
  )
    .populate('actor_user_id', 'display_name')
    .lean();
  if (!doc) throw ApiError.notFound('Notification not found');
  return mapNotification(doc);
}

async function markAllAsRead(actor) {
  const res = await Notification.updateMany(
    { organization_id: actor.organization_id, user_id: actor.id, is_read: false },
    { $set: { is_read: true, read_at: new Date() } },
  );
  return { modified_count: res.modifiedCount || 0 };
}

async function deleteNotification(actor, id) {
  const doc = await Notification.findOneAndDelete({
    _id: id,
    organization_id: actor.organization_id,
    user_id: actor.id,
  }).lean();
  if (!doc) throw ApiError.notFound('Notification not found');
  return true;
}

module.exports = {
  enqueueEmail,
  getTestOutbox,
  clearTestOutbox,
  sendAccountCreatedEmail,
  sendPasswordResetEmail,
  sendAssignmentEmail,
  sendTransitionEmail,
  createNotification,
  createNotifications,
  listNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  deleteNotification,
};
