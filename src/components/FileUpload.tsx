'use client';

import { useCallback, useState, useRef } from 'react';

interface FileUploadProps {
  onTextExtracted: (data: {
    text: string;
    chapters: { title: string; content: string }[];
    pageCount: number;
  }) => void;
  isLoading: boolean;
  setIsLoading: (v: boolean) => void;
}

export default function FileUpload({ onTextExtracted, isLoading, setIsLoading }: FileUploadProps) {
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [useAi, setUseAi] = useState(true);
  const [progress, setProgress] = useState({ message: '', percent: 0 });
  const fileInputRef = useRef<HTMLInputElement>(null);

  const processFile = useCallback(
    async (file: File) => {
      if (file.type !== 'application/pdf') {
        setError('กรุณาอัพโหลดไฟล์ PDF เท่านั้น');
        return;
      }

      setError(null);
      setIsLoading(true);
      setProgress({ message: 'กำลังอัพโหลด...', percent: 0 });

      try {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('useAi', useAi.toString());

        const res = await fetch('/api/extract-pdf', {
          method: 'POST',
          body: formData,
        });

        if (!res.ok) {
          const err = await res.json();
          throw new Error(err.error || 'Failed to extract text');
        }

        // ถ้าไม่ใช้ AI → response เป็น JSON ปกติ
        if (!useAi) {
          const data = await res.json();
          setProgress({ message: 'เสร็จสิ้น!', percent: 100 });
          onTextExtracted(data);
          return;
        }

        // ใช้ AI → อ่าน SSE stream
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
              const event = JSON.parse(dataLine);

              if (event.step === 'pdf') {
                setProgress({ message: event.message, percent: 5 });
              } else if (event.step === 'regex') {
                setProgress({ message: event.message, percent: 15 });
              } else if (event.step === 'ai') {
                // AI progress: 15% - 90%
                const aiPercent = 15 + Math.round((event.percent / 100) * 75);
                setProgress({ message: event.message, percent: aiPercent });
              } else if (event.step === 'chapters') {
                setProgress({ message: event.message, percent: 95 });
              } else if (event.step === 'done') {
                setProgress({ message: 'เสร็จสิ้น!', percent: 100 });
                onTextExtracted(event.result);
              } else if (event.step === 'error') {
                throw new Error(event.message);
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
        setIsLoading(false);
      }
    },
    [onTextExtracted, setIsLoading, useAi]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragActive(false);
      const file = e.dataTransfer.files[0];
      if (file) processFile(file);
    },
    [processFile]
  );

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) processFile(file);
    },
    [processFile]
  );

  return (
    <div className="w-full space-y-4">
      {/* AI toggle */}
      <div className="flex items-center justify-between p-4 bg-white border border-gray-200 rounded-xl">
        <div>
          <p className="text-sm font-medium text-gray-700">AI จัดเรียงข้อความ</p>
          <p className="text-xs text-gray-400 mt-0.5">
            ใช้ Gemini AI แก้คำลอย/สลับที่จาก PDF (ใช้เวลานานขึ้น)
          </p>
        </div>
        <button
          type="button"
          onClick={() => setUseAi(!useAi)}
          disabled={isLoading}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent
                     transition-colors duration-200 ease-in-out focus:outline-none
                     ${useAi ? 'bg-indigo-600' : 'bg-gray-300'}
                     ${isLoading ? 'opacity-50 cursor-not-allowed' : ''}`}
        >
          <span
            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0
                       transition duration-200 ease-in-out
                       ${useAi ? 'translate-x-5' : 'translate-x-0'}`}
          />
        </button>
      </div>

      {/* Drop zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        className={`relative border-2 border-dashed rounded-2xl p-10 text-center transition-all
          ${!isLoading ? 'cursor-pointer' : ''}
          ${dragActive
            ? 'border-indigo-400 bg-indigo-50'
            : 'border-gray-300 bg-gray-50 hover:border-gray-400 hover:bg-gray-100'
          }
          ${isLoading ? 'pointer-events-none' : ''}`}
      >
        {!isLoading && (
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf"
            onChange={handleChange}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
        )}

        <div className="space-y-3">
          {isLoading ? (
            <div className="space-y-4 px-4">
              {/* Progress bar */}
              <div className="w-full bg-gray-200 rounded-full h-3 overflow-hidden">
                <div
                  className="h-full bg-indigo-600 rounded-full transition-all duration-500 ease-out"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
              <div className="flex items-center justify-between">
                <p className="text-sm text-gray-600">{progress.message}</p>
                <p className="text-sm font-semibold text-indigo-600">{progress.percent}%</p>
              </div>
            </div>
          ) : (
            <>
              <svg className="mx-auto h-12 w-12 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                  d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m6.75 12H9.75m1.5-3h3M5.25 20.25h13.5A2.25 2.25 0 0021 18V6a2.25 2.25 0 00-2.25-2.25H5.25A2.25 2.25 0 003 6v12a2.25 2.25 0 002.25 2.25z" />
              </svg>
              <p className="text-base font-medium text-gray-700">
                ลากไฟล์ PDF มาวางที่นี่
              </p>
              <p className="text-sm text-gray-500">หรือคลิกเพื่อเลือกไฟล์</p>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
          {error}
        </div>
      )}
    </div>
  );
}
