'use client';

import { useState, useRef, useEffect } from 'react';
import { addHistory } from '@/lib/history';
import { getSettings } from '@/lib/settings';

function autoDownload(url: string, filename: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
}

interface AudioPlayerProps {
  chapters: { title: string; content: string }[];
  selectedChapter: number;
}

async function readSSE(
  res: Response,
  onEvent: (event: Record<string, unknown>) => void,
) {
  const reader = res.body?.getReader();
  if (!reader) throw new Error('No response stream');

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      const dataLine = line.replace(/^data: /, '').trim();
      if (!dataLine) continue;
      try {
        onEvent(JSON.parse(dataLine));
      } catch (e) {
        if (!(e instanceof SyntaxError)) throw e;
      }
    }
  }
}

export default function AudioPlayer({ chapters, selectedChapter }: AudioPlayerProps) {
  const [isGenerating, setIsGenerating] = useState(false);
  const [isMakingVideo, setIsMakingVideo] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [progressPercent, setProgressPercent] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [generateAll, setGenerateAll] = useState(false);
  const [pendingJobId, setPendingJobId] = useState<string | null>(null);
  const [isResuming, setIsResuming] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const getTitle = (all: boolean) =>
    all ? 'novel-full' : (chapters[selectedChapter]?.title || 'audio');

  // เช็ค jobId ที่ค้างจาก session ก่อน
  useEffect(() => {
    const saved = sessionStorage.getItem('voicenovel-jobId');
    if (saved) setPendingJobId(saved);
  }, []);

  // ===== Resume job ที่ค้าง =====
  const handleResume = async () => {
    if (!pendingJobId) return;
    setIsResuming(true);
    setError(null);

    try {
      const res = await fetch('/api/resume-job', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: pendingJobId }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Resume failed');
      }

      const data = await res.json();
      const downloadUrl = data.downloadUrl;
      setAudioUrl(downloadUrl);
      setAudioBlob(null);

      const title = 'resumed-audio';
      addHistory({ title, format: 'mp3', blobUrl: downloadUrl, sizeMB: data.sizeMB });
      window.dispatchEvent(new Event('history-updated'));
      autoDownload(downloadUrl, `${title}.mp3`);

      sessionStorage.removeItem('voicenovel-jobId');
      setPendingJobId(null);

      if (data.partial) {
        setError(`กู้คืนได้ ${data.chunksUsed}/${data.totalChunks} ส่วน (ไม่ครบ)`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'กู้คืนไม่สำเร็จ';
      // ถ้า job ไม่มีแล้ว (server รีสตาร์ท) ให้ลบ jobId ค้างออก
      if (msg.includes('not found') || msg.includes('404')) {
        sessionStorage.removeItem('voicenovel-jobId');
        setPendingJobId(null);
        setError('งานเก่าหายแล้ว (server รีสตาร์ท) กรุณาสร้างใหม่');
      } else {
        setError(msg);
      }
    } finally {
      setIsResuming(false);
    }
  };

  // ===== ป้องกัน refresh/ปิดหน้า ขณะทำงาน =====
  const busy = isGenerating || isMakingVideo;
  useEffect(() => {
    if (!busy) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = 'กำลังสร้างเสียง/วิดีโออยู่ ถ้าออกจะเสียข้อมูล!';
      return e.returnValue;
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [busy]);

  // ===== ขั้นตอนที่ 1: สร้าง MP3 =====
  const handleGenerateMp3 = async (all: boolean) => {
    const text = all
      ? chapters.map(ch => ch.content).join('\n\n')
      : chapters[selectedChapter]?.content || '';
    if (!text.trim()) return;

    setIsGenerating(true);
    setGenerateAll(all);
    setError(null);
    setProgressMsg('กำลังเตรียมข้อมูล...');
    setProgressPercent(0);

    try {
      const res = await fetch('/api/generate-speech', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, stream: true, voice: getSettings().voice, chunkSize: getSettings().chunkSize }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to generate speech');
      }

      await readSSE(res, (event) => {
        // เซฟ jobId เผื่อ refresh
        if (event.jobId) {
          sessionStorage.setItem('voicenovel-jobId', event.jobId as string);
          setPendingJobId(event.jobId as string);
        }

        if (event.step === 'tts' || event.step === 'concat') {
          setProgressMsg(event.message as string);
          setProgressPercent(event.percent as number);
        } else if (event.step === 'done') {
          setProgressPercent(100);
          const downloadUrl = event.downloadUrl as string;
          const sizeMB = event.sizeMB as string;

          // ใช้ server URL โดยตรง (ไม่โหลดเข้า memory ของ browser)
          setAudioUrl(downloadUrl);
          setAudioBlob(null);

          const title = getTitle(all);
          addHistory({ title, format: 'mp3', blobUrl: downloadUrl, sizeMB });
          window.dispatchEvent(new Event('history-updated'));
          autoDownload(downloadUrl, `${title}.mp3`);
          sessionStorage.removeItem('voicenovel-jobId');
          setPendingJobId(null);
        } else if (event.step === 'error') {
          throw new Error(event.message as string);
        }
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เกิดข้อผิดพลาด');
    } finally {
      setIsGenerating(false);
      setProgressMsg('');
    }
  };

  // ===== ขั้นตอนที่ 2: ตัดต่อ MP3 → MP4 =====
  const handleMakeVideo = async () => {
    if (!audioUrl && !audioBlob) return;

    const text = generateAll
      ? chapters.map(ch => ch.content).join('\n\n')
      : chapters[selectedChapter]?.content || '';

    setIsMakingVideo(true);
    setError(null);
    setProgressMsg('กำลังดาวน์โหลดเสียงจาก server...');
    setProgressPercent(2);

    try {
      // ดาวน์โหลด MP3 จาก server URL
      let mp3Blob: Blob;
      if (audioBlob) {
        mp3Blob = audioBlob;
      } else if (audioUrl) {
        setProgressMsg('กำลังโหลดไฟล์เสียง...');
        const audioRes = await fetch(audioUrl);
        if (!audioRes.ok) throw new Error('ดาวน์โหลดไฟล์เสียงไม่สำเร็จ');
        mp3Blob = await audioRes.blob();
      } else {
        throw new Error('ไม่มีไฟล์เสียง กรุณาสร้างเสียงก่อน');
      }

      const formData = new FormData();
      formData.append('audio', mp3Blob, 'audio.mp3');
      formData.append('text', text);
      formData.append('imageCount', getSettings().imageCount.toString());

      const res = await fetch('/api/generate-video', {
        method: 'POST',
        body: formData,
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to generate video');
      }

      await readSSE(res, (event) => {
        if (event.step === 'error') {
          throw new Error(event.message as string);
        }
        if (event.step !== 'done') {
          setProgressMsg(event.message as string);
          setProgressPercent(event.percent as number);
        } else {
          setProgressPercent(100);
          const downloadUrl = event.downloadUrl as string;
          const sizeMB = event.sizeMB as string;

          setVideoUrl(downloadUrl);

          const title = getTitle(generateAll);
          addHistory({ title, format: 'mp4', blobUrl: downloadUrl, sizeMB });
          window.dispatchEvent(new Event('history-updated'));
          autoDownload(downloadUrl, `${title}.mp4`);
        }
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการตัดต่อวิดีโอ');
    } finally {
      setIsMakingVideo(false);
      setProgressMsg('');
    }
  };

  return (
    <div className="space-y-4">
      {/* Resume job ที่ค้าง */}
      {pendingJobId && !isGenerating && !audioUrl && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-2">
          <p className="text-sm text-amber-800 font-medium">
            พบงานที่ค้างอยู่ (เสียงบางส่วนสร้างเสร็จแล้ว)
          </p>
          <button
            onClick={handleResume}
            disabled={isResuming}
            className="w-full px-4 py-2 bg-amber-500 text-white rounded-lg font-medium text-sm
                       hover:bg-amber-600 disabled:opacity-50 transition-colors"
          >
            {isResuming ? 'กำลังกู้คืน...' : 'กู้คืนเสียงที่สร้างไว้'}
          </button>
          <button
            onClick={() => {
              sessionStorage.removeItem('voicenovel-jobId');
              setPendingJobId(null);
            }}
            className="w-full text-xs text-amber-500 hover:text-amber-700"
          >
            ยกเลิก
          </button>
        </div>
      )}

      {/* ขั้นตอนที่ 1: สร้างเสียง */}
      <div className="flex flex-col gap-2">
        <button
          onClick={() => handleGenerateMp3(false)}
          disabled={busy || !chapters[selectedChapter]?.content?.trim()}
          className="w-full px-4 py-3 bg-indigo-600 text-white rounded-xl font-medium
                     hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {isGenerating && !generateAll ? (
            <span className="flex items-center justify-center gap-2">
              <span className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full" />
              กำลังสร้างเสียง...
            </span>
          ) : (
            `สร้างเสียง - ${chapters[selectedChapter]?.title || 'บทนี้'}`
          )}
        </button>

        {chapters.length > 1 && (
          <button
            onClick={() => handleGenerateMp3(true)}
            disabled={busy}
            className="w-full px-4 py-2.5 bg-gray-600 text-white rounded-xl font-medium text-sm
                       hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {isGenerating && generateAll ? (
              <span className="flex items-center justify-center gap-2">
                <span className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full" />
                กำลังสร้างเสียง...
              </span>
            ) : (
              'สร้างเสียงทั้งหมด'
            )}
          </button>
        )}
      </div>

      {/* Progress bar */}
      {(isGenerating || isMakingVideo) && (
        <div className="space-y-2">
          <div className="w-full bg-gray-200 rounded-full h-3 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ease-out
                ${isMakingVideo ? 'bg-purple-500' : 'bg-indigo-500'}`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <div className="flex items-center justify-between">
            <p className="text-xs text-gray-500">{progressMsg}</p>
            <p className={`text-sm font-semibold ${isMakingVideo ? 'text-purple-600' : 'text-indigo-600'}`}>
              {progressPercent}%
            </p>
          </div>
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
          {error}
        </div>
      )}

      {/* ผลลัพธ์ MP3 + ปุ่มตัดต่อ MP4 */}
      {audioUrl && (
        <div className="p-4 bg-gray-50 border border-gray-200 rounded-xl space-y-3">
          <audio ref={audioRef} controls src={audioUrl} className="w-full" />

          <div className="flex gap-2">
            <button
              onClick={() => autoDownload(audioUrl, `${getTitle(generateAll)}.mp3`)}
              className="flex-1 px-4 py-2.5 bg-green-600 text-white rounded-xl font-medium text-sm
                         hover:bg-green-700 transition-colors flex items-center justify-center gap-2"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              MP3
            </button>

            {/* ขั้นตอนที่ 2: ตัดต่อเป็น MP4 */}
            <button
              onClick={handleMakeVideo}
              disabled={busy}
              className="flex-1 px-4 py-2.5 bg-purple-600 text-white rounded-xl font-medium text-sm
                         hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed
                         transition-colors flex items-center justify-center gap-2"
            >
              {isMakingVideo ? (
                <>
                  <span className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full" />
                  กำลังตัดต่อ...
                </>
              ) : (
                <>
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                      d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                  </svg>
                  ตัดต่อ MP4
                </>
              )}
            </button>
          </div>

          <p className="text-[11px] text-gray-400 text-center">
            MP3 ดาวน์โหลดอัตโนมัติแล้ว | ตัดต่อ MP4 จะสร้างภาพ AI 3 ภาพ + Ken Burns effect
          </p>
        </div>
      )}

      {/* ผลลัพธ์ MP4 */}
      {videoUrl && (
        <div className="p-4 bg-purple-50 border border-purple-200 rounded-xl space-y-3">
          <video ref={videoRef} controls src={videoUrl} className="w-full rounded-lg" />
          <button
            onClick={() => autoDownload(videoUrl, `${getTitle(generateAll)}.mp4`)}
            className="w-full px-4 py-2.5 bg-green-600 text-white rounded-xl font-medium
                       hover:bg-green-700 transition-colors flex items-center justify-center gap-2"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
            ดาวน์โหลด MP4
          </button>
        </div>
      )}
    </div>
  );
}
