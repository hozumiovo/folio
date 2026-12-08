import { PDFDocument, StandardFonts } from 'pdf-lib';

export async function samplePdf(mode: 'text' | 'columns' | 'image' | 'long' = 'text') {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  document.setTitle('Residual-guided sampling');
  const image = mode === 'image' ? await document.embedPng(Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR42mNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==',
    'base64',
  )) : null;
  for (let number = 1; number <= 4; number++) {
    const page = document.addPage([360, 460]);
    if (image) {
      page.drawImage(image, { x: 35, y: 275, width: 180, height: 130 });
    } else {
      page.drawText(`Page ${number} evidence`, { x: 28, y: 407, size: 17, font });
      if (mode === 'columns') {
        page.drawText(`Left column ${number}`, { x: 30, y: 368, size: 12, font });
        page.drawText(`Right column ${number}`, { x: 185, y: 368, size: 12, font });
      }
      if (mode === 'long') {
        for (let line = 0; line < 70; line++) {
          page.drawText('Sampling is compared under four settings. Residual measurements are reported for each grid.', {
            x: 28, y: 390 - 5 * line, size: 5, font,
          });
        }
      }
    }
  }
  return Buffer.from(await document.save());
}
