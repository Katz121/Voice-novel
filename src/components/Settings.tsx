'use client';

import { useState, useEffect, useRef } from 'react';
import { getSettings, saveSettings, VOICE_OPTIONS, type AppSettings } from '@/lib/settings';

export default function Settings() {
  const [isOpen, setIsOpen] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(getSettings());
  const btnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setSettings(getSettings());
  }, []);

  // ปิดเมื่อคลิกข้างนอก
  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: MouseEvent) => {
      const popup = document.getElementById('settings-popup');
      if (popup && !popup.contains(e.target as Node) && !btnRef.current?.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [isOpen]);

  const update = (patch: Partial<AppSettings>) => {
    const updated = saveSettings(patch);
    setSettings(updated);
  };

  return (
    <div className="relative">
      {/* ปุ่ม gear */}
      <button ref={btnRef} onClick={() => setIsOpen(!isOpen)}
        className="p-2 text-stone-400 hover:text-stone-600 hover:bg-stone-100 rounded-lg transition-colors"
        title="ตั้งค่า">
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
        </svg>
      </button>

      {/* Popup ทางขวา */}
      {isOpen && (
        <div id="settings-popup"
          className="absolute right-0 top-full mt-2 w-80 bg-white rounded-xl shadow-2xl border border-gray-200
                     max-h-[70vh] overflow-y-auto z-50">
          <div className="p-4 border-b border-gray-100 flex items-center justify-between sticky top-0 bg-white rounded-t-xl">
            <h2 className="font-semibold text-gray-800 text-sm">ตั้งค่า</h2>
            <button onClick={() => setIsOpen(false)} className="p-1 text-gray-400 hover:text-gray-600">
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div className="p-4 space-y-4">
            {/* เสียง */}
            <div>
              <label className="text-xs font-medium text-gray-700 block mb-1.5">เสียงอ่าน (TTS)</label>
              <div className="space-y-1 max-h-40 overflow-y-auto">
                {VOICE_OPTIONS.map((v) => (
                  <button key={v.value} onClick={() => update({ voice: v.value })}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-left transition-colors
                      ${settings.voice === v.value
                        ? 'bg-indigo-100 text-indigo-700 ring-1 ring-indigo-300'
                        : 'bg-gray-50 text-gray-700 hover:bg-gray-100'}`}>
                    <div>
                      <span className="font-medium">{v.label}</span>
                      <span className="text-gray-400 ml-1.5">{v.desc}</span>
                    </div>
                    <span className={`text-[9px] px-1 py-0.5 rounded
                      ${v.gender === 'ชาย' ? 'bg-blue-100 text-blue-600' : 'bg-pink-100 text-pink-600'}`}>
                      {v.gender}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Chunk size */}
            <div>
              <label className="text-xs font-medium text-gray-700 block mb-1">
                ขนาด chunk ({settings.chunkSize})
              </label>
              <p className="text-[10px] text-gray-400 mb-1">เล็ก = เร็ว เปลือง quota | ใหญ่ = ช้า ประหยัด</p>
              <input type="range" min={500} max={4000} step={500}
                value={settings.chunkSize}
                onChange={(e) => update({ chunkSize: parseInt(e.target.value) })}
                className="w-full accent-indigo-600 h-1.5" />
              <div className="flex justify-between text-[9px] text-gray-400">
                <span>500</span><span>2000</span><span>4000</span>
              </div>
            </div>

            {/* จำนวนภาพ */}
            <div>
              <label className="text-xs font-medium text-gray-700 block mb-1">
                จำนวนภาพ ({settings.imageCount})
              </label>
              <input type="range" min={1} max={5} step={1}
                value={settings.imageCount}
                onChange={(e) => update({ imageCount: parseInt(e.target.value) })}
                className="w-full accent-teal-600 h-1.5" />
              <div className="flex justify-between text-[9px] text-gray-400">
                <span>1</span><span>3</span><span>5</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
