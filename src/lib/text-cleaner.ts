/**
 * จัดเรียงข้อความที่ดึงมาจาก PDF ที่มักจะมีปัญหาตัวอักษรกระโดด
 * - ลบ line break ที่ตัดกลางประโยค
 * - รวมบรรทัดที่ถูกตัดแบ่ง
 * - ลบช่องว่างซ้ำ
 * - จัดการอักขระขยะจาก PDF
 * - รักษาย่อหน้าที่ถูกต้อง
 */
export function cleanPdfText(rawText: string): string {
  let text = rawText;

  // ลบ BOM และ zero-width characters
  text = text.replace(/[\uFEFF\u200B\u200C\u200D\u00AD]/g, '');

  // ลบอักขระ control characters ยกเว้น newline, tab
  text = text.replace(/[^\S\n\t ]/g, ' ');

  // แปลง \r\n เป็น \n
  text = text.replace(/\r\n/g, '\n');
  text = text.replace(/\r/g, '\n');

  // ลบ URL / ลิงก์ขยะ (blogspot, website โปรโมท ฯลฯ)
  text = text.replace(/https?:\/\/[^\s)>\]]+/g, '');
  text = text.replace(/www\.[^\s)>\]]+/g, '');

  // ลบบรรทัดที่มีแต่ชื่อเว็บ/โปรโมทนิยาย (เช่น "novel-lk.blogspot.com", "อ่านต่อได้ที่...")
  text = text.replace(/^.*(?:blogspot|wordpress|facebook|line\.me|readawrite|fictionlog|dreame|joylada|dek-d\.com|novelcool|wattpad).*$/gim, '');
  text = text.replace(/^.*(?:อ่านต่อได้ที่|ติดตามได้ที่|ดาวน์โหลดที่|สนับสนุนที่|อ่านฟรีที่|คลิกที่นี่).*$/gm, '');

  // ลบ header/footer ที่มักซ้ำทุกหน้า (ตัวเลขหน้า)
  text = text.replace(/^\s*\d+\s*$/gm, '');

  // รวมบรรทัดที่ถูกตัดกลางคำ/ประโยค
  // ถ้าบรรทัดไม่ได้จบด้วยเครื่องหมายวรรคตอน ให้รวมกับบรรทัดถัดไป
  const lines = text.split('\n');
  const merged: string[] = [];
  let buffer = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    if (line === '') {
      // บรรทัดว่าง = ย่อหน้าใหม่
      if (buffer) {
        merged.push(buffer);
        buffer = '';
      }
      merged.push('');
      continue;
    }

    if (buffer === '') {
      buffer = line;
    } else {
      // ตรวจสอบว่าบรรทัดก่อนหน้าจบด้วยเครื่องหมายวรรคตอนหรือไม่
      const endsWithPunctuation = /[.!?。！？…\u0E2F\u0E46"')\]]+$/.test(buffer);
      const startsWithCapitalOrThai = /^[A-Zก-๙"'(\[]/.test(line);

      if (endsWithPunctuation && startsWithCapitalOrThai) {
        // น่าจะเป็นย่อหน้าใหม่
        merged.push(buffer);
        buffer = line;
      } else {
        // รวมบรรทัด - เว้นวรรคตาม PDF เดิม (บรรทัดที่ตัดมักตัดตรงช่องว่างระหว่างคำ)
        buffer += ' ' + line;
      }
    }
  }
  if (buffer) {
    merged.push(buffer);
  }

  text = merged.join('\n');

  // ลบช่องว่างซ้ำ (แต่ไม่ลบ newline)
  text = text.replace(/[ \t]+/g, ' ');

  // ลบช่องว่างท้ายบรรทัด
  text = text.replace(/[ \t]+$/gm, '');

  // ลบบรรทัดว่างซ้ำเกิน 2 บรรทัด
  text = text.replace(/\n{3,}/g, '\n\n');

  // Trim
  text = text.trim();

  return text;
}

const AI_CLEAN_CHUNK_SIZE = 8000; // ตัวอักษรต่อ chunk สำหรับส่ง AI

/**
 * ใช้ Gemini AI เรียบเรียงข้อความที่กระโดดจาก PDF
 * - จัดเรียงคำที่ลอย/สลับที่
 * - แก้คำที่ถูกตัดครึ่ง
 * - ลบขยะที่ไม่ใช่เนื้อเรื่อง
 * - รักษาเนื้อหาเดิมให้ครบถ้วน
 */
/** รวบรวม API keys ทั้งหมด */
function getAllApiKeys(): string[] {
  const keys: string[] = [];
  const primary = process.env.GEMINI_API_KEY;
  if (primary) keys.push(primary);
  for (let i = 2; i <= 20; i++) {
    const key = process.env[`GEMINI_API_KEY_${i}`];
    if (key) keys.push(key);
  }
  return keys;
}

/**
 * AI เรียบเรียงข้อความ — parallel หลาย key ช่วยกันทำพร้อมกัน
 * แบ่ง chunks ให้แต่ละ key แล้ว label index เพื่อรวมตามลำดับ
 */
export async function aiCleanText(
  text: string,
  onProgress?: (current: number, total: number) => void,
): Promise<string> {
  const keys = getAllApiKeys();
  if (keys.length === 0) throw new Error('No GEMINI_API_KEY configured');

  const chunks = splitForAiClean(text);

  // ถ้ามีแค่ 1 chunk ไม่ต้อง parallel
  if (chunks.length === 1) {
    onProgress?.(1, 1);
    return await callGeminiClean(keys[0], chunks[0]);
  }

  const concurrency = Math.min(keys.length, chunks.length);
  const results: (string | null)[] = new Array(chunks.length).fill(null);
  let completed = 0;

  // แบ่งงานล่วงหน้า: key N รับ chunk N, N+concurrency, N+2*concurrency, ...
  const assignments: Map<number, number[]> = new Map();
  for (let i = 0; i < concurrency; i++) {
    assignments.set(i, []);
  }
  for (let i = 0; i < chunks.length; i++) {
    assignments.get(i % concurrency)!.push(i);
  }

  async function worker(workerIdx: number) {
    const key = keys[workerIdx % keys.length];
    const myChunks = assignments.get(workerIdx) || [];

    for (const chunkIdx of myChunks) {
      try {
        console.log(`[AI Clean] Agent#${workerIdx + 1} → chunk ${chunkIdx + 1}/${chunks.length}`);
        const cleaned = await callGeminiClean(key, chunks[chunkIdx]);
        results[chunkIdx] = cleaned;
      } catch (err) {
        console.error(`[AI Clean] chunk ${chunkIdx + 1} failed:`, err);
        // fallback: เก็บ original text
        results[chunkIdx] = chunks[chunkIdx];
      }
      completed++;
      onProgress?.(completed, chunks.length);
    }
  }

  // เริ่ม workers พร้อมกัน
  await Promise.all(
    Array.from({ length: concurrency }, (_, i) => worker(i))
  );

  // รวมตามลำดับ
  return results.map(r => r || '').join('\n\n');
}

function splitForAiClean(text: string): string[] {
  if (text.length <= AI_CLEAN_CHUNK_SIZE) return [text];

  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > 0) {
    if (remaining.length <= AI_CLEAN_CHUNK_SIZE) {
      chunks.push(remaining);
      break;
    }

    // ตัดที่ย่อหน้า
    let cut = remaining.lastIndexOf('\n\n', AI_CLEAN_CHUNK_SIZE);
    if (cut < AI_CLEAN_CHUNK_SIZE * 0.3) {
      cut = remaining.lastIndexOf('\n', AI_CLEAN_CHUNK_SIZE);
    }
    if (cut < AI_CLEAN_CHUNK_SIZE * 0.3) {
      cut = AI_CLEAN_CHUNK_SIZE;
    }

    chunks.push(remaining.substring(0, cut));
    remaining = remaining.substring(cut).trimStart();
  }

  return chunks;
}

async function callGeminiClean(apiKey: string, text: string): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;

  const body = {
    contents: [
      {
        parts: [
          {
            text: `คุณเป็นผู้เชี่ยวชาญในการจัดเรียงข้อความภาษาไทยที่ดึงมาจาก PDF

ข้อความด้านล่างถูกดึงจาก PDF นิยาย ซึ่งมักมีปัญหา:
- คำลอย/ตัวอักษรสลับตำแหน่ง
- คำถูกตัดครึ่งแล้วไปต่อบรรทัดใหม่
- ช่องว่างผิดตำแหน่ง (เว้นวรรคกลางคำ หรือคำติดกัน)
- ข้อความขยะ เช่น ชื่อเว็บ โฆษณา watermark

กรุณาจัดเรียงข้อความให้อ่านได้ถูกต้องสมบูรณ์ โดย:
1. แก้คำที่ลอย/สลับที่ให้กลับมาถูกตำแหน่ง
2. ต่อคำที่ถูกตัดครึ่งให้สมบูรณ์
3. แก้ช่องว่างให้ถูกต้อง (เว้นวรรคตามหลักภาษาไทย)
4. ลบข้อความขยะที่ไม่ใช่เนื้อเรื่อง
5. ห้ามเพิ่มเนื้อหาใหม่ ห้ามสรุป ห้ามเปลี่ยนคำ — แค่จัดเรียงให้ถูกต้อง
6. คงย่อหน้าเดิมไว้

ตอบเฉพาะข้อความที่จัดเรียงแล้ว ไม่ต้องอธิบายอะไรเพิ่มเติม

ข้อความ:
${text}`,
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
    },
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const err = await res.text();
    console.error('Gemini AI clean error:', err);
    // ถ้า AI ล้มเหลว ส่งข้อความเดิมกลับ
    return text;
  }

  const data = await res.json();
  const result = data.candidates?.[0]?.content?.parts?.[0]?.text;
  return result?.trim() || text;
}

/**
 * แบ่งข้อความเป็นบทตาม pattern ทั่วไปของนิยาย
 */
export function splitChapters(text: string): { title: string; content: string }[] {
  // Pattern สำหรับหัวบทนิยายไทย
  const chapterPattern = /^(บทที่\s*\d+|ตอนที่\s*\d+|ส่วนที่\s*\d+|หมวดที่\s*\d+|ภาค(?:ที่)?\s*\d+|Chapter\s*\d+|EP\.?\s*\d+|Vol\.?\s*\d+|Part\s*\d+|\*\*ตอนที่\s*\d+)/im;

  const parts = text.split(chapterPattern);

  if (parts.length <= 1) {
    // ไม่พบ pattern บท ให้ใช้ทั้งหมดเป็นบทเดียว
    return [{ title: 'เนื้อเรื่อง', content: text }];
  }

  const chapters: { title: string; content: string }[] = [];

  // parts[0] คือข้อความก่อนบทแรก (อาจเป็นคำนำ)
  if (parts[0].trim()) {
    chapters.push({ title: 'คำนำ', content: parts[0].trim() });
  }

  // จับคู่ title + content
  for (let i = 1; i < parts.length; i += 2) {
    const title = parts[i]?.trim() || `บทที่ ${Math.ceil(i / 2)}`;
    const content = parts[i + 1]?.trim() || '';
    if (content) {
      chapters.push({ title, content });
    }
  }

  return chapters;
}
