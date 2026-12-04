import { readFile } from 'node:fs/promises';
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';

let assets;
function certificateAssets() {
  return assets ||= Promise.all([
    readFile(new URL('./certificate-assets/template.pdf', import.meta.url)),
    readFile(new URL('./certificate-assets/NotoSerif-Regular.ttf', import.meta.url)),
  ]).catch(error => { assets = null; throw error; });
}
export function proposedCertificateName(user) {
  const name = (user.full_name || [user.first_name, user.last_name].filter(Boolean).join(' ')).trim();
  const abbreviations = new Set('md do phd scd edd drph mbbs mbchb mph mhs mha mba ms msc ma med bs bsc ba bgs rn np dnp msn bsn pa pac facp facs faap fccp frcp'.split(' '));
  const credentials = String(user.degree || '').split(/[,;/]+/).map(s => s.trim())
    .filter(s => abbreviations.has(s.toLowerCase().replace(/[. -]/g, '')) && !name.toLowerCase().includes(s.toLowerCase()));
  return [name, ...credentials].filter(Boolean).join(', ');
}
export function validateCertificateName(value) {
  if (typeof value !== 'string') throw Object.assign(new Error('Confirm your certificate name.'), { status: 400 });
  const name = value.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 100 || /[\p{Cc}\p{Cf}<>]/u.test(name)) {
    throw Object.assign(new Error('Use a name and abbreviated credentials between 2 and 100 characters.'), { status: 400 });
  }
  return name;
}
export async function createCertificate({ name, title, completedAt }) {
  const [template, fontBytes] = await certificateAssets();
  const pdf = await PDFDocument.load(template);
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(fontBytes, { subset: true });
  const supported = new Set(font.getCharacterSet());
  if ([...name].some(char => !supported.has(char.codePointAt(0)))) throw Object.assign(new Error('This name contains characters the certificate font cannot display. Please contact SEMCME for assistance.'), { status: 400 });
  const page = pdf.getPages()[0];
  const { width } = page.getSize();
  const ink = rgb(0.10, 0.20, 0.34);
  function centered(text, y, desiredSize, maxWidth = 620) {
    const size = Math.min(desiredSize, desiredSize * maxWidth / Math.max(font.widthOfTextAtSize(text, desiredSize), 1));
    page.drawText(text, { x: (width - font.widthOfTextAtSize(text, size)) / 2, y, size, font, color: ink });
  }
  centered(name, 320, 25, 590);
  const words = title.split(/\s+/);
  const lines = [''];
  for (const word of words) {
    const last = lines.length - 1;
    const candidate = [lines[last], word].filter(Boolean).join(' ');
    if (lines[last] && font.widthOfTextAtSize(candidate, 12) > 610) lines.push(word);
    else lines[last] = candidate;
  }
  // A bounded title block fits even long lecture titles without touching the date.
  const titleLines = lines.length > 3 ? [title] : lines;
  titleLines.forEach((line, index) => centered(line, 210 - index * 16, 12));
  const date = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' }).format(new Date(completedAt));
  centered(date, 125, 15);
  pdf.setTitle(`Certificate of Completion - ${title}`);
  pdf.setAuthor('Southeast Michigan Center for Medical Education');
  pdf.setCreationDate(new Date(completedAt));
  pdf.setModificationDate(new Date(completedAt));
  return Buffer.from(await pdf.save());
}
