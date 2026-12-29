export const TTS_VOICE_OPTIONS = Object.freeze([
  { name: 'malay_male', gender: 'Male', style: 'Malaysian' },
  { name: 'malay_female', gender: 'Female', style: 'Malaysian' },
  { name: 'Charon', gender: 'Male', style: 'Informative' },
  { name: 'Orus', gender: 'Male', style: 'Firm' },
  { name: 'Despina', gender: 'Female', style: 'Smooth' }
].map(Object.freeze));
export const TTS_VOICES = Object.freeze(TTS_VOICE_OPTIONS.map(v => v.name));
export const LEGACY_VOICE_MAP = Object.freeze({ Schedar: 'malay_male', Gacrux: 'malay_female', Vindemiatrix: 'malay_female' });
