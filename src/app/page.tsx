'use client';

import { useState } from 'react';
import FileUpload from '@/components/FileUpload';
import TextEditor from '@/components/TextEditor';
import AudioPlayer from '@/components/AudioPlayer';
import History from '@/components/History';
import SavedNovels from '@/components/SavedNovels';
import MergeClips from '@/components/MergeClips';
import Settings from '@/components/Settings';
import VoiceInfo from '@/components/VoiceInfo';
import BatchTTS from '@/components/BatchTTS';

interface Chapter {
  title: string;
  content: string;
}

export default function Home() {
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [novelTitle, setNovelTitle] = useState('');
  const [selectedChapter, setSelectedChapter] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [pageCount, setPageCount] = useState(0);

  const handleTextExtracted = (data: {
    text: string;
    chapters: Chapter[];
    pageCount: number;
  }) => {
    setChapters(data.chapters);
    setNovelTitle(data.chapters[0]?.title || 'นิยาย');
    setPageCount(data.pageCount);
    setSelectedChapter(0);
    setShowEditor(true);
  };

  const [showEditor, setShowEditor] = useState(false);
  const hasText = showEditor || (chapters.length > 0 && chapters.some((ch) => ch.content.length > 0));

  return (
    <main className="min-h-screen bg-gradient-to-b from-stone-50 to-stone-100">
      {/* Header */}
      <header className="border-b border-stone-200 bg-white/80 backdrop-blur-sm sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-3 sm:px-4 py-3 sm:py-4 flex items-center gap-2 sm:gap-3">
          <div className="h-9 w-9 bg-indigo-600 rounded-lg flex items-center justify-center">
            <svg className="h-5 w-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
            </svg>
          </div>
          <div>
            <h1 className="text-lg font-semibold text-stone-800">Voice Novel</h1>
            <p className="text-xs text-stone-500">แปลงนิยาย PDF เป็นเสียง MP3</p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            {pageCount > 0 && (
              <span className="text-sm text-stone-500">{pageCount} หน้า</span>
            )}
            <Settings />
          </div>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-3 sm:px-4 py-4 sm:py-8">
        {!hasText ? (
          /* Upload state */
          <div className="max-w-xl mx-auto space-y-6">
            <div className="text-center space-y-2">
              <h2 className="text-2xl font-bold text-stone-800">อัพโหลดนิยาย PDF</h2>
              <p className="text-stone-500">
                ระบบจะดึงข้อความ จัดเรียงตัวอักษร แล้วแปลงเป็นเสียง MP3
              </p>
            </div>
            <FileUpload
              onTextExtracted={handleTextExtracted}
              isLoading={isLoading}
              setIsLoading={setIsLoading}
            />

            {/* Paste text directly */}
            <div className="text-center">
              <p className="text-sm text-stone-400 mb-2">หรือ</p>
              <button
                onClick={() => {
                  setChapters([{ title: 'เนื้อเรื่อง', content: '' }]);
                  setShowEditor(true);
                }}
                className="text-sm text-indigo-600 hover:text-indigo-700 underline"
              >
                วางข้อความโดยตรง
              </button>
            </div>

            {/* นิยายที่บันทึกไว้ */}
            <SavedNovels
              onLoad={(loadedChapters, loadedTitle) => {
                setChapters(loadedChapters);
                setNovelTitle(loadedTitle);
                setSelectedChapter(0);
                setShowEditor(true);
              }}
            />
          </div>
        ) : (
          /* Editor + Player state */
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 lg:gap-6">
            {/* Text editor - 2 columns */}
            <div className="lg:col-span-2 bg-white rounded-2xl shadow-sm border border-stone-200 p-3 sm:p-5 flex flex-col"
                 style={{ minHeight: '400px' }}>
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-semibold text-stone-800">ข้อความนิยาย</h2>
                <button
                  onClick={() => {
                    setChapters([]);
                    setPageCount(0);
                    setShowEditor(false);
                  }}
                  className="text-sm text-stone-400 hover:text-red-500 transition-colors"
                >
                  อัพโหลดไฟล์ใหม่
                </button>
              </div>
              <TextEditor
                novelTitle={novelTitle}
                chapters={chapters}
                onChaptersChange={setChapters}
                selectedChapter={selectedChapter}
                onSelectChapter={setSelectedChapter}
              />
            </div>

            {/* Audio/Video player - 1 column */}
            <div className="space-y-4">
              <div className="bg-white rounded-2xl shadow-sm border border-stone-200 p-5">
                <h2 className="font-semibold text-stone-800 mb-4">สร้างเสียง / วิดีโอ</h2>
                <div className="space-y-4">
                  <VoiceInfo />
                  <AudioPlayer chapters={chapters} selectedChapter={selectedChapter} />
                </div>
              </div>
              <BatchTTS chapters={chapters} />
              <History />
              <MergeClips />
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
