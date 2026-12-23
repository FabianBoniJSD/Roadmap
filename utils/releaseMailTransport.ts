import { createTransport } from 'nodemailer';
import type { ReleaseMailConfig } from './releaseMailConfig';

export function createReleaseTransport({ host, port }: ReleaseMailConfig) {
  // The internal relay authenticates the sending host. Use STARTTLS when
  // advertised and leave certificate verification enabled.
  return createTransport({
    host,
    port,
    secure: false,
    pool: true,
    maxConnections: 2,
    maxMessages: 40,
    maxRequeues: 0,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 20000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
}

// Retry only negative SMTP replies and failures known to precede delivery.
// After a lost DATA acknowledgement an automatic replay could duplicate mail.
export function deliveryFailure(error: unknown): 'temporary' | 'failed' | 'uncertain' {
  const { responseCode, code, command } = (error || {}) as {
    responseCode?: number;
    code?: string;
    command?: string;
  };
  if (responseCode >= 400 && responseCode < 500) return 'temporary';
  if (responseCode >= 500 && responseCode < 600) return 'failed';
  if (
    ['ENOTFOUND', 'EAI_AGAIN', 'EDNS', 'ECONNREFUSED'].includes(code) ||
    ['EHLO', 'HELO', 'STARTTLS', 'MAIL FROM', 'RCPT TO'].includes(command)
  )
    return 'temporary';
  if (['EENVELOPE', 'EMESSAGE'].includes(code)) return 'failed';
  return 'uncertain';
}
