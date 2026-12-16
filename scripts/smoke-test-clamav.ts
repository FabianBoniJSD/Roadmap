import { existsSync } from 'node:fs';
import JSZip from 'jszip';
import { MalwareScanError, scanBufferForMalware } from '../utils/malwareScan';

async function verifyScanner() {
  // Generate a small DOCX entirely in memory, without sending it to SharePoint.
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  </Types>`
  );
  zip.file(
    '_rels/.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
    <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  </Relationships>`
  );
  zip.file(
    'word/document.xml',
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
    <w:body><w:p><w:r><w:t>${'Roadmap test document. '.repeat(4350)}</w:t></w:r></w:p></w:body>
  </w:document>`
  );
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'STORE' });
  const transport = await scanBufferForMalware(bytes);
  console.log(`ClamAV DOCX scan passed (${bytes.length} bytes via ${transport}).`);
}

verifyScanner().catch((error: unknown) => {
  const reason = error instanceof MalwareScanError ? error.reason : 'UNEXPECTED';
  console.error(`ClamAV DOCX scan failed (${reason}).`);
  if (process.platform === 'linux') {
    const daemon = ['/usr/sbin/clamd', '/usr/bin/clamd', '/usr/local/sbin/clamd'].some((path) =>
      existsSync(path)
    );
    const cli = existsSync('/usr/bin/clamscan');
    const database = ['daily.cvd', 'daily.cld'].some((file) =>
      existsSync('/var/lib/clamav/' + file)
    );
    console.error(
      `ClamAV at standard locations: daemon=${daemon}, cli=${cli}, daily database=${database}.`
    );
  }
  process.exitCode = 1;
});
