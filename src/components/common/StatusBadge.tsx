import React from 'react';

type StatusTone = 'nominal' | 'warning' | 'critical' | 'info' | 'neutral';

const TONE_CLASSES: Record<StatusTone, string> = {
  nominal: 'text-[#16A34A]',
  warning: 'text-[#D97706]',
  critical: 'text-[#DC2626]',
  info: 'text-[#0284C7]',
  neutral: 'text-[#475569]',
};

const TONE_GLYPH: Record<StatusTone, string> = {
  nominal: '●',
  warning: '▲',
  critical: '✖',
  info: '◆',
  neutral: '○',
};

export function inferStatusTone(status: string): StatusTone {
  const s = status.toUpperCase();
  if (
    s.includes('VERIFIED') ||
    s.includes('PAID') ||
    s.includes('NOMINAL') ||
    s.includes('ACTIVE') ||
    s.includes('APPROVED') ||
    s.includes('ACCEPTED') ||
    s.includes('COMPLETED') ||
    s.includes('RELEASED')
  ) {
    return 'nominal';
  }
  if (
    s.includes('CRITICAL') ||
    s.includes('PANIC') ||
    s.includes('REJECTED') ||
    s.includes('EXPIRED') ||
    s.includes('SUSPENDED') ||
    s.includes('CLOSED') ||
    s.includes('UNPAID')
  ) {
    return 'critical';
  }
  if (
    s.includes('WARNING') ||
    s.includes('PENDING') ||
    s.includes('PARTIAL') ||
    s.includes('OVERRIDE') ||
    s.includes('SECOND_OPINION') ||
    s.includes('AMENDED') ||
    s.includes('OPEN')
  ) {
    return 'warning';
  }
  if (s.includes('PROCESSING') || s.includes('IN_TRANSIT') || s.includes('ACCESSIONED') || s.includes('SUBMITTED')) {
    return 'info';
  }
  return 'neutral';
}

export function StatusBadge({ status, tone }: { status: string; tone?: StatusTone }) {
  const resolved = tone || inferStatusTone(status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap tabular-nums ${TONE_CLASSES[resolved]}`}
    >
      <span aria-hidden="true">{TONE_GLYPH[resolved]}</span>
      <span>{status.replace(/_/g, ' ')}</span>
    </span>
  );
}
