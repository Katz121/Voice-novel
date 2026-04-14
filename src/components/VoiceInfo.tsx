'use client';

import { useState, useEffect } from 'react';
import { getSettings, VOICE_OPTIONS } from '@/lib/settings';

export default function VoiceInfo() {
  const [voice, setVoice] = useState('Puck');

  useEffect(() => {
    setVoice(getSettings().voice);
    const handler = () => setVoice(getSettings().voice);
    window.addEventListener('settings-updated', handler);
    return () => window.removeEventListener('settings-updated', handler);
  }, []);

  const info = VOICE_OPTIONS.find(v => v.value === voice);

  return (
    <div className="p-3 bg-indigo-50 border border-indigo-100 rounded-lg">
      <p className="text-xs text-indigo-600 font-medium mb-1">Gemini 2.5 Flash TTS</p>
      <p className="text-xs text-indigo-500">
        เสียง: {info?.label || voice} ({info?.gender || '-'}) — {info?.desc || ''}
      </p>
    </div>
  );
}
