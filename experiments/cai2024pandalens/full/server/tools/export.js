// Process 9 — (blog_1 + moment_records_2* + selected_moments_1*) -> [tool_1 compose] -> (travel_document_1: multimodal)
import fs from 'node:fs';
import path from 'node:path';
import { Document, Packer, Paragraph, TextRun, HeadingLevel, ImageRun, PageBreak } from 'docx';
import { getState, PHOTO_DIR } from '../state.js';

function jpegSize(buf) {
  // read SOFn marker for width/height
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return { width: 640, height: 480 };
}

function photoRun(id, maxW = 450) {
  const file = path.join(PHOTO_DIR, `${id}.jpg`);
  if (!fs.existsSync(file)) return null;
  const data = fs.readFileSync(file);
  const { width, height } = jpegSize(data);
  const w = Math.min(maxW, width);
  return new ImageRun({ type: 'jpg', data, transformation: { width: w, height: Math.round((height / width) * w) } });
}

export async function exportDocx() {
  const st = getState();
  const blog = st.blog.versions.at(-1);
  if (!blog) throw new Error('no blog to export');
  const byId = Object.fromEntries(st.moment_records.map((m) => [m.id, m]));
  const children = [new Paragraph({ text: blog.title, heading: HeadingLevel.TITLE })];
  for (const para of blog.body.split(/\n\s*\n/)) children.push(new Paragraph({ children: [new TextRun(para.trim())], spacing: { after: 200 } }));

  children.push(new Paragraph({ text: 'Photos', heading: HeadingLevel.HEADING_1 }));
  for (const id of st.selected_moments) {
    const m = byId[id]; const img = m && photoRun(id);
    if (!img) continue;
    children.push(new Paragraph({ children: [img] }));
    children.push(new Paragraph({ children: [new TextRun({ text: m.context.photo_caption, italics: true })], spacing: { after: 240 } }));
  }

  children.push(new Paragraph({ children: [new PageBreak()] }));
  children.push(new Paragraph({ text: 'Moment log', heading: HeadingLevel.HEADING_1 }));
  for (const m of [...st.moment_records].sort((a, b) => a.timestamp - b.timestamp)) {
    const where = m.context.location?.label || (m.context.location ? `${m.context.location.lat?.toFixed(4)}, ${m.context.location.lon?.toFixed(4)}` : 'unknown place');
    children.push(new Paragraph({ text: `${new Date(m.timestamp).toLocaleString()} — ${where}${st.selected_moments.includes(m.id) ? ' (in blog)' : ''}`, heading: HeadingLevel.HEADING_3 }));
    const img = photoRun(m.id, 220);
    if (img) children.push(new Paragraph({ children: [img] }));
    children.push(new Paragraph({ children: [new TextRun(m.summary)] }));
    if (m.context.voice_transcript) children.push(new Paragraph({ children: [new TextRun({ text: `Comment: “${m.context.voice_transcript}”`, italics: true })] }));
    for (const d of m.dialogue.filter((d) => d.answer)) {
      children.push(new Paragraph({ children: [new TextRun({ text: `Q: ${d.question}`, bold: true }), new TextRun(`  A: ${d.answer}`)] }));
    }
    children.push(new Paragraph({ text: '', spacing: { after: 200 } }));
  }
  return Packer.toBuffer(new Document({ creator: 'System X', title: blog.title, sections: [{ children }] }));
}
