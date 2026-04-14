import { GoogleGenAI, type Modality } from '@google/genai';
import { execFile } from 'child_process';
import { writeFile, readFile, unlink, mkdir } from 'fs/promises';
import { join } from 'path';
// ใช้ .cache/tmp ใน project แทน OS temp (ไม่หายตอนรีสตาร์ท)
import { randomUUID } from 'crypto';

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 2000;

// เสียงที่ใช้ — set ได้จาก setVoice()
let currentVoice = 'Puck';

export function setVoice(voice: string) {
  currentVoice = voice;
  console.log(`[TTS] Voice set to: ${voice}`);
}

// ===== API Key Pool =====
// กระจาย request ไปหลาย key เพื่อหลีกเลี่ยง rate limit
// แต่ละ key มี 100 req/วัน → 7 keys = 700 req/วัน

const API_KEYS: string[] = [];
const keyStats = new Map<string, { used: number; lastError: number }>();

function initKeys() {
  if (API_KEYS.length > 0) return;

  // อ่าน key จาก env: GEMINI_API_KEY, GEMINI_API_KEY_2, GEMINI_API_KEY_3, ...
  const primary = process.env.GEMINI_API_KEY;
  if (primary) API_KEYS.push(primary);

  for (let i = 2; i <= 20; i++) {
    const key = process.env[`GEMINI_API_KEY_${i}`];
    if (key) API_KEYS.push(key);
  }

  if (API_KEYS.length === 0) throw new Error('No GEMINI_API_KEY configured');

  for (const key of API_KEYS) {
    keyStats.set(key, { used: 0, lastError: 0 });
  }

  console.log(`[TTS] Loaded ${API_KEYS.length} API keys`);
}

/**
 * เลือก key ที่ดีที่สุด: ใช้น้อยสุด + ไม่เพิ่ง error
 */
function pickBestKey(): string {
  initKeys();

  const now = Date.now();
  const cooldown = 60_000; // key ที่ error ต้องรอ 1 นาที

  // เรียงตาม: ไม่อยู่ใน cooldown > ใช้น้อยสุด
  const candidates = API_KEYS
    .map(key => ({ key, stats: keyStats.get(key)! }))
    .sort((a, b) => {
      const aCooling = now - a.stats.lastError < cooldown ? 1 : 0;
      const bCooling = now - b.stats.lastError < cooldown ? 1 : 0;
      if (aCooling !== bCooling) return aCooling - bCooling;
      return a.stats.used - b.stats.used;
    });

  return candidates[0].key;
}

function markKeyUsed(key: string) {
  const stats = keyStats.get(key);
  if (stats) stats.used++;
}

function markKeyError(key: string) {
  const stats = keyStats.get(key);
  if (stats) stats.lastError = Date.now();
}

/**
 * ทำความสะอาดข้อความก่อนส่ง TTS
 * [ข้อความ] = ข้อความประกอบนิยาย เก็บไว้อ่าน แค่ลบวงเล็บเหลี่ยม
 */
function cleanTextForTTS(text: string): string {
  let cleaned = text;
  // แปลง [ข้อความ] → เอาแค่ข้อความข้างใน (เป็นข้อความประกอบนิยาย ต้องอ่าน)
  cleaned = cleaned.replace(/\[([^\]]+)\]/g, '$1');
  // ลบ " ที่อยู่เดี่ยวๆ บนบรรทัด
  cleaned = cleaned.replace(/^\s*[""\u201C\u201D]\s*$/gm, '');
  // ลบช่องว่าง/บรรทัดว่างซ้ำ
  cleaned = cleaned.replace(/\n{3,}/g, '\n\n');
  cleaned = cleaned.trim();
  return cleaned;
}

/**
 * เรียก Gemini TTS API — ใช้ key pool + retry + auto-switch key เมื่อ rate limit
 */
export async function textToSpeech(rawText: string): Promise<Buffer> {
  const text = cleanTextForTTS(rawText);
  if (!text) throw new Error('No text to speak after cleanup');

  initKeys();
  let lastError: Error | null = null;

  // retry: ลองหลาย key ถ้า key แรก rate limit
  const maxAttempts = Math.min(MAX_RETRIES * API_KEYS.length, API_KEYS.length * 2);

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const apiKey = pickBestKey();
    const keyIndex = API_KEYS.indexOf(apiKey) + 1;

    try {
      const client = new GoogleGenAI({ apiKey });

      const response = await client.models.generateContent({
        model: 'gemini-2.5-flash-preview-tts',
        contents: [{ role: 'user', parts: [{ text }] }],
        config: {
          responseModalities: ['AUDIO' as Modality],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: currentVoice },
            },
          },
        },
      });

      const audioData = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;

      if (!audioData?.data) {
        throw new Error('No audio data in Gemini response');
      }

      markKeyUsed(apiKey);
      return Buffer.from(audioData.data, 'base64');
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      const msg = lastError.message;

      // Rate limit → mark key + ลอง key ถัดไปทันที
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota')) {
        console.error(`[TTS] Key #${keyIndex} rate limited, switching...`);
        markKeyError(apiKey);
        continue; // ไม่ต้อง delay ลอง key ใหม่เลย
      }

      // Error อื่น → delay แล้ว retry
      console.error(`[TTS] Key #${keyIndex} attempt ${attempt} failed:`, msg.substring(0, 100));
      markKeyError(apiKey);

      if (attempt < maxAttempts) {
        await new Promise(r => setTimeout(r, RETRY_DELAY_MS));
      }
    }
  }

  throw lastError || new Error('TTS failed: all keys exhausted');
}

/**
 * แปลง raw PCM เป็น MP3 ด้วย ffmpeg
 */
export async function pcmToMp3(pcmBuffer: Buffer): Promise<Buffer> {
  const tempDir = join(process.cwd(), '.cache', 'tmp');
  await mkdir(tempDir, { recursive: true });

  const id = randomUUID();
  const pcmPath = join(tempDir, `${id}.pcm`);
  const mp3Path = join(tempDir, `${id}.mp3`);

  try {
    await writeFile(pcmPath, pcmBuffer);

    await new Promise<void>((resolve, reject) => {
      execFile(
        'ffmpeg',
        ['-f', 's16le', '-ar', '24000', '-ac', '1', '-i', pcmPath,
         '-codec:a', 'libmp3lame', '-b:a', '192k', '-y', mp3Path],
        { timeout: 30000 },
        (error, _stdout, stderr) => {
          if (error) reject(new Error(`ffmpeg error: ${stderr || error.message}`));
          else resolve();
        }
      );
    });

    return await readFile(mp3Path);
  } finally {
    await unlink(pcmPath).catch(() => {});
    await unlink(mp3Path).catch(() => {});
  }
}

/**
 * แปลงข้อความเป็น MP3 (TTS + conversion)
 */
export async function textToMp3(text: string): Promise<Buffer> {
  const pcm = await textToSpeech(text);
  const mp3 = await pcmToMp3(pcm);
  return mp3;
}

/**
 * Parallel TTS: แต่ละ API key เป็น agent ทำงานพร้อมกัน
 * แบ่ง chunks ให้แต่ละ key แล้ว label ด้วย index เพื่อรวมตามลำดับทีหลัง
 *
 * เช่น 21 chunks + 7 keys:
 *   Key#1: chunk 0, 7, 14
 *   Key#2: chunk 1, 8, 15
 *   Key#3: chunk 2, 9, 16
 *   ...
 */
export async function parallelTextToMp3(
  chunks: string[],
  onProgress?: (completed: number, total: number, chunkIndex: number, mp3Buffer?: Buffer) => void,
): Promise<Buffer[]> {
  initKeys();

  // ถ้ามี chunk น้อย ใช้แค่ key เท่าที่จำเป็น
  if (chunks.length === 1) {
    const mp3 = await textToMp3(chunks[0]);
    onProgress?.(1, 1, 0, mp3);
    return [mp3];
  }

  const concurrency = Math.min(API_KEYS.length, chunks.length);
  const results: (Buffer | null)[] = new Array(chunks.length).fill(null);
  let completed = 0;

  // แบ่งงานล่วงหน้า: key N รับ chunk N, N+concurrency, N+2*concurrency, ...
  const assignments: Map<number, number[]> = new Map();
  for (let i = 0; i < concurrency; i++) {
    assignments.set(i, []);
  }
  for (let i = 0; i < chunks.length; i++) {
    const workerIdx = i % concurrency;
    assignments.get(workerIdx)!.push(i);
  }

  async function worker(keyIndex: number) {
    const apiKey = API_KEYS[keyIndex];
    const myChunks = assignments.get(keyIndex) || [];

    for (const chunkIdx of myChunks) {
      const text = chunks[chunkIdx];
      const label = `[Agent#${keyIndex + 1} → chunk ${chunkIdx + 1}/${chunks.length}]`;

      try {
        console.log(`${label} Starting...`);
        const cleaned = cleanTextForTTS(text);
        if (!cleaned) {
          completed++;
          onProgress?.(completed, chunks.length, chunkIdx);
          continue;
        }

        // TTS with retry — ถ้า key นี้ rate limit ลอง key อื่น
        let pcm: Buffer | null = null;
        for (let retry = 0; retry < 3; retry++) {
          const useKey = retry === 0 ? apiKey : pickBestKey();
          try {
            const client = new GoogleGenAI({ apiKey: useKey });
            const response = await client.models.generateContent({
              model: 'gemini-2.5-flash-preview-tts',
              contents: [{ role: 'user', parts: [{ text: cleaned }] }],
              config: {
                responseModalities: ['AUDIO' as Modality],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: currentVoice },
                  },
                },
              },
            });

            const audioData = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
            if (audioData?.data) {
              pcm = Buffer.from(audioData.data, 'base64');
              markKeyUsed(useKey);
              break;
            }
            throw new Error('No audio data');
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.error(`${label} retry ${retry + 1} failed: ${msg.substring(0, 80)}`);
            if (msg.includes('429') || msg.includes('quota')) markKeyError(useKey);
            if (retry < 2) await new Promise(r => setTimeout(r, 2000 * (retry + 1)));
          }
        }

        if (pcm && pcm.length > 0) {
          const mp3 = await pcmToMp3(pcm);
          results[chunkIdx] = mp3;
          completed++;
          onProgress?.(completed, chunks.length, chunkIdx, mp3);
          console.log(`${label} OK`);
        } else {
          console.error(`${label} Failed after retries`);
          completed++;
          onProgress?.(completed, chunks.length, chunkIdx);
        }
      } catch (err) {
        console.error(`${label} Fatal:`, err);
        completed++;
        onProgress?.(completed, chunks.length, chunkIdx);
      }
    }
  }

  // เริ่ม workers พร้อมกัน
  await Promise.all(
    Array.from({ length: concurrency }, (_, i) => worker(i))
  );

  // รักษาลำดับ: เก็บเฉพาะที่สำเร็จ แต่ต้องรู้ว่าอันไหนหาย
  const final: Buffer[] = [];
  const failed: number[] = [];
  for (let i = 0; i < results.length; i++) {
    const buf = results[i];
    if (buf && buf.length > 0) {
      final.push(buf);
    } else {
      failed.push(i + 1);
    }
  }

  if (final.length === 0) {
    throw new Error('TTS ล้มเหลวทุก chunk — อาจ quota หมดทุก key');
  }
  if (failed.length > 0) {
    console.warn(`[TTS] WARNING: chunks ${failed.join(',')} failed — audio may have gaps`);
  }
  return final;
}

/**
 * ต่อไฟล์ MP3 หลายไฟล์เข้าด้วยกัน
 * ใช้ unique folder ป้องกัน parallel ชนกัน
 */
export async function concatenateMp3(mp3Buffers: Buffer[]): Promise<Buffer> {
  if (mp3Buffers.length === 0) throw new Error('No MP3 buffers to concatenate');
  if (mp3Buffers.length === 1) return mp3Buffers[0];

  // สร้าง folder แยกสำหรับแต่ละ concat job
  const jobId = randomUUID();
  const jobDir = join(process.cwd(), '.cache', 'tmp', jobId);
  await mkdir(jobDir, { recursive: true });

  const listPath = join(jobDir, 'list.txt');
  const outputPath = join(jobDir, 'output.mp3');
  const partPaths: string[] = [];

  try {
    // เขียน part files
    const listLines: string[] = [];
    for (let i = 0; i < mp3Buffers.length; i++) {
      const partPath = join(jobDir, `part${String(i).padStart(4, '0')}.mp3`);
      await writeFile(partPath, mp3Buffers[i]);
      partPaths.push(partPath);
      // ffmpeg concat ต้องใช้ forward slash
      listLines.push(`file '${partPath.replace(/\\/g, '/')}'`);
    }

    // เขียน list file
    await writeFile(listPath, listLines.join('\n'), 'utf-8');

    // ตรวจสอบว่า list file เขียนถูกต้อง
    const listCheck = await readFile(listPath, 'utf-8');
    console.log(`[Concat] ${mp3Buffers.length} parts, list lines: ${listCheck.split('\n').length}`);

    await new Promise<void>((resolve, reject) => {
      execFile(
        'ffmpeg',
        ['-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', '-y', outputPath],
        { timeout: 120000, maxBuffer: 10 * 1024 * 1024 },
        (error, _stdout, stderr) => {
          if (error) {
            const errLines = (stderr || '').split('\n').filter(l => /error/i.test(l));
            reject(new Error(`ffmpeg concat: ${errLines.join('; ') || error.message}`));
          } else {
            resolve();
          }
        }
      );
    });

    return await readFile(outputPath);
  } finally {
    // Cleanup entire job folder
    for (const p of [...partPaths, listPath, outputPath]) {
      await unlink(p).catch(() => {});
    }
    const { rmdir } = await import('fs/promises');
    await rmdir(jobDir).catch(() => {});
  }
}
