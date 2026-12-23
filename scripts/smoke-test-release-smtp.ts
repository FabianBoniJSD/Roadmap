import { releaseMailConfig } from '../utils/releaseMailConfig';
import { createReleaseTransport } from '../utils/releaseMailTransport';

async function verifyReleaseSmtp() {
  const config = releaseMailConfig();
  if (!config) {
    console.warn('::warning::Release SMTP disabled or incorrectly configured.');
    return;
  }
  const transport = createReleaseTransport(config);
  try {
    // Only the SMTP greeting, EHLO and optional STARTTLS. Never a mail envelope.
    await transport.verify();
    process.stdout.write('Release SMTP handshake passed. No message sent.\n');
  } catch (error) {
    const { responseCode, code } = error as { responseCode?: number; code?: string };
    const status = Number.isInteger(responseCode)
      ? responseCode
      : /^[A-Z_]+$/.test(code)
        ? code
        : 'unknown';
    console.warn('::warning::Release SMTP handshake failed (' + status + '). No message sent.');
  } finally {
    transport.close();
  }
}

void verifyReleaseSmtp();
