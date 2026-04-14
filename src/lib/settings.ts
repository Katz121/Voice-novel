/**
 * App settings — เก็บใน localStorage
 */

export interface AppSettings {
  voice: string;
  chunkSize: number;
  imageCount: number;
  imageModel: 'gemini-3-pro' | 'gemini-flash' | 'imagen-4';
}

const STORAGE_KEY = 'voicenovel-settings';

export const VOICE_OPTIONS = [
  { value: 'Puck', label: 'Puck', desc: 'สดใส ร่าเริง', gender: 'ชาย' },
  { value: 'Charon', label: 'Charon', desc: 'สุขุม ให้ข้อมูล', gender: 'ชาย' },
  { value: 'Enceladus', label: 'Enceladus', desc: 'เบา นุ่ม', gender: 'ชาย' },
  { value: 'Algieba', label: 'Algieba', desc: 'นุ่มนวล ลื่นไหล', gender: 'ชาย' },
  { value: 'Achird', label: 'Achird', desc: 'เป็นมิตร อบอุ่น', gender: 'ชาย' },
  { value: 'Algenib', label: 'Algenib', desc: 'กระฉับกระเฉง', gender: 'ชาย' },
  { value: 'Kore', label: 'Kore', desc: 'หนักแน่น จริงจัง', gender: 'หญิง' },
  { value: 'Zephyr', label: 'Zephyr', desc: 'สดใส สว่าง', gender: 'หญิง' },
  { value: 'Aoede', label: 'Aoede', desc: 'สบายๆ เป็นกันเอง', gender: 'หญิง' },
  { value: 'Leda', label: 'Leda', desc: 'อ่อนเยาว์ กระฉับ', gender: 'หญิง' },
  { value: 'Despina', label: 'Despina', desc: 'นุ่ม ราบเรียบ', gender: 'หญิง' },
  { value: 'Callirrhoe', label: 'Callirrhoe', desc: 'ผ่อนคลาย สบาย', gender: 'หญิง' },
  { value: 'Achernar', label: 'Achernar', desc: 'นุ่มนวล สง่า', gender: 'หญิง' },
];

export const DEFAULT_SETTINGS: AppSettings = {
  voice: 'Puck',
  chunkSize: 2000,
  imageCount: 3,
  imageModel: 'gemini-3-pro',
};

export function getSettings(): AppSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const data = localStorage.getItem(STORAGE_KEY);
    return data ? { ...DEFAULT_SETTINGS, ...JSON.parse(data) } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: Partial<AppSettings>) {
  const current = getSettings();
  const updated = { ...current, ...settings };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  window.dispatchEvent(new Event('settings-updated'));
  return updated;
}
