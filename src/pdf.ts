import { createReadStream, createWriteStream } from 'fs';
import { fileURLToPath } from 'url';
import { pipeline } from 'stream/promises';
import PDFDocument from 'pdfkit';
import { PuncOptions, PDFResult } from './types';
import { validateOptions } from './validation';
import { removeAndReplace } from './streams';

// Next to the package, not the caller's working directory: src/ and dist/ both sit one level down.
const FONT = fileURLToPath(new URL('../lib/fonts/Inconsolata-Regular.ttf', import.meta.url));

export async function createPDF(
  filePath: string,
  options?: PuncOptions | string
): Promise<PDFResult> {
  const validatedOptions = validateOptions(filePath, options);
  const pathToFile = `${filePath}-visual.pdf`;

  let processedText = '';
  await pipeline(
    createReadStream(filePath, { encoding: validatedOptions.encoding }),
    removeAndReplace(/[a-zA-Z\d]+/g, ' ', chunk => {
      processedText += chunk;
    })
  );

  // The PDF file is only opened once the text has been read, so a failed read leaves nothing behind.
  const pdf = new PDFDocument();
  pdf.font(FONT).fontSize(25).text(processedText);
  pdf.end();
  await pipeline(pdf, createWriteStream(pathToFile));

  return { success: true, pathToFile };
}
