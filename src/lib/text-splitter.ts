/**
 * แบ่งข้อความเป็น chunks สำหรับ Gemini TTS
 * Gemini TTS มี limit 8192 input tokens แต่ข้อความยาวจะ generate นานมาก
 * ใช้ chunk เล็กๆ (~500 ตัวอักษร) เพื่อให้ response เร็วและ retry ง่าย
 */

const DEFAULT_CHUNK_LENGTH = 2000;

export function splitTextToChunks(text: string, maxLen?: number): string[] {
  const MAX_CHUNK_LENGTH = maxLen || DEFAULT_CHUNK_LENGTH;
  if (text.length <= MAX_CHUNK_LENGTH) {
    return [text];
  }

  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > 0) {
    if (remaining.length <= MAX_CHUNK_LENGTH) {
      chunks.push(remaining.trim());
      break;
    }

    let cutIndex = MAX_CHUNK_LENGTH;

    // พยายามตัดที่จุดจบย่อหน้า
    const paragraphEnd = remaining.lastIndexOf('\n\n', cutIndex);
    if (paragraphEnd > MAX_CHUNK_LENGTH * 0.3) {
      cutIndex = paragraphEnd;
    } else {
      // ตัดที่จุดจบประโยค (ภาษาไทยใช้เว้นวรรค + คำลงท้าย)
      const sentenceEnders = /[.!?。！？\u0E2F\u0E46""\n]/g;
      let lastSentenceEnd = -1;
      let match;

      while ((match = sentenceEnders.exec(remaining)) !== null) {
        if (match.index > MAX_CHUNK_LENGTH) break;
        if (match.index > MAX_CHUNK_LENGTH * 0.3) {
          lastSentenceEnd = match.index + 1;
        }
      }

      if (lastSentenceEnd > 0) {
        cutIndex = lastSentenceEnd;
      } else {
        // ตัดที่ช่องว่าง
        const spaceIndex = remaining.lastIndexOf(' ', cutIndex);
        if (spaceIndex > MAX_CHUNK_LENGTH * 0.3) {
          cutIndex = spaceIndex;
        }
      }
    }

    chunks.push(remaining.substring(0, cutIndex).trim());
    remaining = remaining.substring(cutIndex).trim();
  }

  return chunks.filter(c => c.length > 0);
}
