import { GoogleGenAI } from '@google/genai';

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
 * สร้างภาพประกอบนิยาย ขนาด 16:9 (1408x768) เหมาะกับ YouTube
 * ใช้ Imagen 4.0 — รองรับ aspectRatio: '16:9' จริง
 * Fallback: Gemini 2.5 Flash Image (ถ้า Imagen fail)
 */
export async function generateNovelImages(
  text: string,
  count: number = 3,
  onProgress?: (current: number, total: number) => void,
): Promise<Buffer[]> {
  const keys = getAllApiKeys();
  if (keys.length === 0) throw new Error('No GEMINI_API_KEY configured');

  const chunkSize = Math.ceil(text.length / count);
  const prompts: string[] = [];

  for (let i = 0; i < count; i++) {
    const excerpt = text.substring(i * chunkSize, (i + 1) * chunkSize).substring(0, 400);
    prompts.push(
      `Cinematic wide landscape illustration for a fantasy novel YouTube video. ` +
      `Style: digital painting, epic fantasy, dramatic moody lighting, rich vivid colors, depth of field, ultra detailed, professional quality. ` +
      `No text, no words, no letters, no watermarks, no UI elements. ` +
      `Scene: "${excerpt}"`
    );
  }

  let completed = 0;
  const results = await Promise.all(
    prompts.map(async (prompt, i) => {
      const apiKey = keys[i % keys.length];

      // ใช้ Gemini 3 Pro Image (Nano Banana Pro) — ฟรี + ได้ 16:9
      try {
        const client = new GoogleGenAI({ apiKey });
        const res = await client.models.generateContent({
          model: 'gemini-3-pro-image-preview',
          contents: [{ role: 'user', parts: [{ text: `Generate a wide 16:9 landscape image (1920x1080): ${prompt}` }] }],
          config: { responseModalities: ['IMAGE', 'TEXT'] as never },
        });

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const parts = (res.candidates?.[0]?.content?.parts || []) as any[];
        const imgPart = parts.find((p: { inlineData?: unknown }) => p.inlineData);
        if (imgPart?.inlineData?.data) {
          console.log(`[Image] #${i + 1} OK (Gemini 3 Pro Image, ~16:9)`);
          completed++;
          onProgress?.(completed, count);
          return Buffer.from(imgPart.inlineData.data, 'base64');
        }
      } catch (err) {
        console.error(`[Image] #${i + 1} Gemini 3 Pro failed:`, err instanceof Error ? err.message.substring(0, 80) : err);
      }

      // Fallback: Gemini 2.5 Flash Image
      try {
        console.log(`[Image] #${i + 1} fallback to Gemini 2.5 Flash Image...`);
        const client = new GoogleGenAI({ apiKey });
        const res = await client.models.generateContent({
          model: 'gemini-2.5-flash-image',
          contents: [{ role: 'user', parts: [{ text: `Generate a wide 16:9 landscape image: ${prompt}` }] }],
          config: { responseModalities: ['IMAGE', 'TEXT'] as never },
        });

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const parts = (res.candidates?.[0]?.content?.parts || []) as any[];
        const imgPart = parts.find((p: { inlineData?: unknown }) => p.inlineData);
        if (imgPart?.inlineData?.data) {
          console.log(`[Image] #${i + 1} fallback OK`);
          completed++;
          onProgress?.(completed, count);
          return Buffer.from(imgPart.inlineData.data, 'base64');
        }
      } catch (err2) {
        console.error(`[Image] #${i + 1} fallback failed:`, err2);
      }

      console.log(`[Image] #${i + 1} using placeholder`);
      completed++;
      onProgress?.(completed, count);
      return createPlaceholderImage(i);
    })
  );

  return results;
}

/**
 * Placeholder gradient 1920x1080
 */
function createPlaceholderImage(index: number): Buffer {
  const width = 1920;
  const height = 1080;
  const header = `P6\n${width} ${height}\n255\n`;
  const headerBuf = Buffer.from(header, 'ascii');
  const pixelData = Buffer.alloc(width * height * 3);

  const colors = [
    [20, 10, 40],
    [10, 25, 40],
    [30, 15, 10],
  ];
  const [br, bg, bb] = colors[index % colors.length];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 3;
      const factor = y / height;
      pixelData[offset] = Math.floor(br * (1 - factor * 0.5));
      pixelData[offset + 1] = Math.floor(bg * (1 - factor * 0.5));
      pixelData[offset + 2] = Math.floor(bb * (1 - factor * 0.5));
    }
  }

  return Buffer.concat([headerBuf, pixelData]);
}
