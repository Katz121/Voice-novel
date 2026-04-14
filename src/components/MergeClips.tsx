'use client';

import { useState, useRef, useEffect } from 'react';
import { addHistory } from '@/lib/history';
import { getSettings } from '@/lib/settings';

type OutputFormat = 'mp3' | 'mp4';

interface ClipItem {
  id: string;
  name: string;
  file: File;
  sizeMB: string;
}

interface ImageItem {
  id: string;
  name: string;
  previewUrl: string;
  file?: File;           // อัพโหลดเอง
  base64?: string;       // เจนจาก AI
  mimeType: string;
}

function autoDownload(url: string, filename: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
}

export default function MergeClips() {
  const [isOpen, setIsOpen] = useState(false);
  const [format, setFormat] = useState<OutputFormat>('mp3');
  const [clips, setClips] = useState<ClipItem[]>([]);
  const [images, setImages] = useState<ImageItem[]>([]);
  const [isMerging, setIsMerging] = useState(false);
  const [isGenImages, setIsGenImages] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState('');
  const [progressPercent, setProgressPercent] = useState(0);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [resultType, setResultType] = useState<OutputFormat>('mp3');

  useEffect(() => {
    if (!isMerging && !isGenImages) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [isMerging, isGenImages]);

  const clipInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const dragItem = useRef<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  // ===== Clips =====
  const addClipFiles = (files: FileList) => {
    const newClips: ClipItem[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (f.type === 'audio/mpeg' || f.name.endsWith('.mp3')) {
        newClips.push({
          id: Date.now().toString(36) + Math.random().toString(36).substring(2, 5) + i,
          name: f.name.replace('.mp3', ''),
          file: f,
          sizeMB: (f.size / 1024 / 1024).toFixed(1),
        });
      }
    }
    setClips(prev => [...prev, ...newClips]);
    setResultUrl(null);
  };

  const removeClip = (id: string) => setClips(prev => prev.filter(c => c.id !== id));

  const moveClip = (idx: number, dir: -1 | 1) => {
    const newIdx = idx + dir;
    if (newIdx < 0 || newIdx >= clips.length) return;
    const updated = [...clips];
    [updated[idx], updated[newIdx]] = [updated[newIdx], updated[idx]];
    setClips(updated);
  };

  // ===== Images =====
  const addImageFiles = (files: FileList) => {
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (f.type.startsWith('image/')) {
        const url = URL.createObjectURL(f);
        setImages(prev => [...prev, {
          id: Date.now().toString(36) + i,
          name: f.name,
          previewUrl: url,
          file: f,
          mimeType: f.type,
        }]);
      }
    }
  };

  const removeImage = (id: string) => setImages(prev => prev.filter(img => img.id !== id));

  // เจนภาพ AI จากชื่อคลิป
  const handleGenImagesFromClips = async () => {
    const text = clips.map(c => c.name).join(' ');
    if (!text.trim()) return;

    setIsGenImages(true);
    setProgress('กำลังสร้างภาพ AI...');

    try {
      const res = await fetch('/api/generate-images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, count: getSettings().imageCount }),
      });

      if (!res.ok) throw new Error('Failed to generate images');

      const reader = res.body?.getReader();
      if (!reader) throw new Error('No stream');

      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const d = line.replace(/^data: /, '').trim();
          if (!d) continue;
          try {
            const ev = JSON.parse(d);
            if (ev.step === 'generating') {
              setProgress(ev.message);
            } else if (ev.step === 'done') {
              const newImages: ImageItem[] = ev.images.map((img: { data: string; mimeType: string }, i: number) => ({
                id: Date.now().toString(36) + i,
                name: `AI-image-${i + 1}`,
                previewUrl: `data:${img.mimeType};base64,${img.data}`,
                base64: img.data,
                mimeType: img.mimeType,
              }));
              setImages(prev => [...prev, ...newImages]);
            } else if (ev.step === 'error') {
              throw new Error(ev.message);
            }
          } catch (e) {
            if (e instanceof SyntaxError) continue;
            throw e;
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เกิดข้อผิดพลาด');
    } finally {
      setIsGenImages(false);
      setProgress('');
    }
  };

  // ===== Merge =====
  const handleMerge = async () => {
    if (clips.length < 1) return;
    if (format === 'mp4' && images.length === 0) {
      setError('ต้องมีภาพอย่างน้อย 1 ภาพสำหรับ MP4');
      return;
    }

    setIsMerging(true);
    setError(null);
    setProgress('กำลังเตรียมไฟล์...');
    setProgressPercent(0);

    try {
      const formData = new FormData();
      formData.append('format', format);

      for (const clip of clips) {
        formData.append('clips', clip.file);
      }

      if (format === 'mp4') {
        for (const img of images) {
          if (img.file) {
            formData.append('images', img.file);
          } else if (img.base64) {
            const bytes = Uint8Array.from(atob(img.base64), c => c.charCodeAt(0));
            const blob = new Blob([bytes], { type: img.mimeType });
            formData.append('images', blob, `${img.name}.${img.mimeType.includes('png') ? 'png' : 'jpg'}`);
          }
        }
      }

      const res = await fetch('/api/merge-clips', {
        method: 'POST',
        body: formData,
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Merge failed');
      }

      // อ่าน SSE stream
      const reader = res.body?.getReader();
      if (!reader) throw new Error('No stream');
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const d = line.replace(/^data: /, '').trim();
          if (!d) continue;
          try {
            const ev = JSON.parse(d);
            if (ev.step === 'error') throw new Error(ev.message);
            if (ev.step === 'done') {
              setProgressPercent(100);
              setResultUrl(ev.downloadUrl);
              setResultType(ev.format || format);

              const ext = ev.format || format;
              const filename = `merged-${clips.length}-clips.${ext}`;
              addHistory({ title: filename.replace(`.${ext}`, ''), format: ext, blobUrl: ev.downloadUrl, sizeMB: ev.sizeMB });
              window.dispatchEvent(new Event('history-updated'));
              autoDownload(ev.downloadUrl, filename);
            } else {
              setProgress(ev.message);
              setProgressPercent(ev.percent || 0);
            }
          } catch (e) {
            if (e instanceof SyntaxError) continue;
            throw e;
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เกิดข้อผิดพลาด');
    } finally {
      setIsMerging(false);
      setProgress('');
      setProgressPercent(0);
    }
  };

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-stone-200 p-5">
      <button onClick={() => setIsOpen(!isOpen)} className="w-full flex items-center justify-between">
        <h2 className="font-semibold text-stone-800 flex items-center gap-2">
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16m-7 6h7" />
          </svg>
          รวมคลิป / ตัดต่อวิดีโอ
        </h2>
        <svg className={`h-4 w-4 text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
          fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {isOpen && (
        <div className="mt-4 space-y-4">
          {/* Format toggle */}
          <div className="flex bg-gray-100 rounded-lg p-1">
            <button onClick={() => setFormat('mp3')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors
                ${format === 'mp3' ? 'bg-white text-indigo-700 shadow-sm' : 'text-gray-500'}`}>
              MP3 (รวมเสียง)
            </button>
            <button onClick={() => setFormat('mp4')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors
                ${format === 'mp4' ? 'bg-white text-purple-700 shadow-sm' : 'text-gray-500'}`}>
              MP4 (วิดีโอ + ภาพ)
            </button>
          </div>

          {/* === คลิปเสียง === */}
          <div>
            <p className="text-xs font-medium text-gray-600 mb-2">คลิปเสียง MP3</p>
            <input ref={clipInputRef} type="file" accept=".mp3,audio/mpeg" multiple className="hidden"
              onChange={(e) => e.target.files && addClipFiles(e.target.files)} />
            <button onClick={() => clipInputRef.current?.click()} disabled={isMerging}
              className="w-full px-3 py-2 border-2 border-dashed border-gray-300 rounded-lg text-xs text-gray-500
                         hover:border-indigo-300 hover:text-indigo-600 transition-colors disabled:opacity-50">
              + เพิ่มไฟล์ MP3
            </button>

            {clips.length > 0 && (
              <div className="mt-2 space-y-1">
                {clips.map((clip, idx) => (
                  <div key={clip.id} draggable
                    onDragStart={() => { dragItem.current = idx; }}
                    onDragOver={(e) => { e.preventDefault(); setDragOverIdx(idx); }}
                    onDrop={() => {
                      if (dragItem.current !== null && dragItem.current !== idx) {
                        const u = [...clips]; const [item] = u.splice(dragItem.current, 1); u.splice(idx, 0, item); setClips(u);
                      }
                      dragItem.current = null; setDragOverIdx(null);
                    }}
                    onDragEnd={() => setDragOverIdx(null)}
                    className={`flex items-center gap-2 p-2 rounded-lg text-xs cursor-grab
                      ${dragOverIdx === idx ? 'bg-indigo-50 border border-indigo-200' : 'bg-gray-50'}`}>
                    <span className="w-5 h-5 flex items-center justify-center bg-indigo-100 text-indigo-700
                                     text-[10px] font-bold rounded-full shrink-0">{idx + 1}</span>
                    <span className="flex-1 truncate text-gray-700">{clip.name}</span>
                    <span className="text-[10px] text-gray-400">{clip.sizeMB}MB</span>
                    <button onClick={() => moveClip(idx, -1)} disabled={idx === 0}
                      className="p-0.5 text-gray-400 hover:text-gray-600 disabled:opacity-30">
                      <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" /></svg>
                    </button>
                    <button onClick={() => moveClip(idx, 1)} disabled={idx === clips.length - 1}
                      className="p-0.5 text-gray-400 hover:text-gray-600 disabled:opacity-30">
                      <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                    </button>
                    <button onClick={() => removeClip(clip.id)} className="p-0.5 text-gray-400 hover:text-red-500">
                      <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* === ภาพประกอบ (MP4 only) === */}
          {format === 'mp4' && (
            <div>
              <p className="text-xs font-medium text-gray-600 mb-2">ภาพประกอบวิดีโอ</p>

              <div className="flex gap-2 mb-2">
                <input ref={imageInputRef} type="file" accept="image/*" multiple className="hidden"
                  onChange={(e) => e.target.files && addImageFiles(e.target.files)} />
                <button onClick={() => imageInputRef.current?.click()} disabled={isMerging}
                  className="flex-1 px-3 py-2 border-2 border-dashed border-gray-300 rounded-lg text-xs text-gray-500
                             hover:border-teal-300 hover:text-teal-600 transition-colors disabled:opacity-50">
                  + อัพโหลดภาพ
                </button>
                <button onClick={handleGenImagesFromClips}
                  disabled={isMerging || isGenImages || clips.length === 0}
                  className="flex-1 px-3 py-2 bg-teal-100 text-teal-700 rounded-lg text-xs font-medium
                             hover:bg-teal-200 disabled:opacity-50 transition-colors">
                  {isGenImages ? 'กำลังเจน...' : 'AI เจนภาพ 3 ภาพ'}
                </button>
              </div>

              {images.length > 0 && (
                <div className="grid grid-cols-3 gap-2">
                  {images.map((img) => (
                    <div key={img.id} className="relative group">
                      <img src={img.previewUrl} alt={img.name}
                        className="w-full aspect-video object-cover rounded-lg border border-gray-200" />
                      <button onClick={() => removeImage(img.id)}
                        className="absolute top-1 right-1 p-1 bg-black/50 text-white rounded-full
                                   opacity-0 group-hover:opacity-100 transition-opacity">
                        <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {format === 'mp4' && images.length === 0 && (
                <p className="text-[10px] text-gray-400 mt-1">
                  ต้องมีภาพอย่างน้อย 1 ภาพ สามารถอัพโหลดเองหรือให้ AI เจนได้
                </p>
              )}
            </div>
          )}

          {/* Progress bar */}
          {(isMerging || progress) && (
            <div className="space-y-1.5">
              <div className="w-full bg-gray-200 rounded-full h-2.5 overflow-hidden">
                <div className={`h-full rounded-full transition-all duration-500 ease-out
                  ${format === 'mp4' ? 'bg-purple-500' : 'bg-indigo-500'}`}
                  style={{ width: `${progressPercent}%` }} />
              </div>
              <div className="flex items-center justify-between">
                <p className="text-xs text-gray-500 flex items-center gap-1">
                  <span className="animate-spin h-3 w-3 border-2 border-indigo-500 border-t-transparent rounded-full" />
                  {progress}
                </p>
                <p className={`text-xs font-semibold ${format === 'mp4' ? 'text-purple-600' : 'text-indigo-600'}`}>
                  {progressPercent}%
                </p>
              </div>
            </div>
          )}

          {/* Merge button */}
          {clips.length >= 1 && (
            <button onClick={handleMerge}
              disabled={isMerging || isGenImages || (format === 'mp4' && images.length === 0)}
              className={`w-full px-4 py-2.5 text-white rounded-xl font-medium text-sm transition-colors
                         disabled:opacity-50 disabled:cursor-not-allowed
                         ${format === 'mp4' ? 'bg-purple-600 hover:bg-purple-700' : 'bg-indigo-600 hover:bg-indigo-700'}`}>
              {isMerging ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full" />
                  กำลังรวม...
                </span>
              ) : format === 'mp4' ? (
                `ตัดต่อ MP4 (${clips.length} คลิป + ${images.length} ภาพ)`
              ) : (
                `รวม ${clips.length} คลิป เป็น MP3`
              )}
            </button>
          )}

          {error && (
            <div className="p-2 bg-red-50 border border-red-200 rounded-lg text-red-700 text-xs">{error}</div>
          )}

          {/* Result */}
          {resultUrl && (
            <div className="p-3 bg-green-50 border border-green-200 rounded-lg space-y-2">
              {resultType === 'mp4' ? (
                <video controls src={resultUrl} className="w-full rounded-lg" />
              ) : (
                <audio controls src={resultUrl} className="w-full" />
              )}
              <button onClick={() => autoDownload(resultUrl, `merged.${resultType}`)}
                className="w-full px-3 py-2 bg-green-600 text-white rounded-lg text-sm font-medium
                           hover:bg-green-700 transition-colors flex items-center justify-center gap-2">
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
                ดาวน์โหลด {resultType.toUpperCase()}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
