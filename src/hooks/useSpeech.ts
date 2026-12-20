import { useCallback, useEffect, useRef, useState } from 'react';
import { toSpeakable } from '../lib/format';

type RecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: any) => void) | null;
  onerror: ((event: any) => void) | null;
  onend: (() => void) | null;
};

export interface SpeechController {
  ttsSupported: boolean;
  sttSupported: boolean;
  speaking: boolean;
  listening: boolean;
  interim: string;
  muted: boolean;
  toggleMuted: () => void;
  voiceError: string | null;
  clearVoiceError: () => void;
  speak: (text: string) => void;
  cancelSpeech: () => void;
  startListening: (onFinal: (text: string) => void) => void;
  stopListening: () => void;
}

function getRecognitionCtor(): (new () => RecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const found = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition ?? null;
  return found || null;
}

export function useSpeech(): SpeechController {
  const [ttsSupported] = useState<boolean>(
    () =>
      typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'
  );
  const [sttSupported] = useState<boolean>(() => Boolean(getRecognitionCtor()));
  const [speaking, setSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);

  const muteRef = useRef(muted);
  muteRef.current = muted;
  const voiceRef = useRef<SpeechSynthesisVoice | null>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const recognitionRef = useRef<RecognitionLike | null>(null);
  const finalRef = useRef('');
  const onFinalRef = useRef<((text: string) => void) | null>(null);

  useEffect(() => {
    if (!ttsSupported) return;
    const loadVoices = () => {
      try {
        const voices = window.speechSynthesis.getVoices();
        const english = voices.filter((voice) => voice.lang.toLowerCase().startsWith('en'));
        voiceRef.current =
          english.find((voice) => /Samantha|Google US English|Microsoft Aria|Microsoft Jenny|Zira/i.test(voice.name)) ??
          english.find((voice) => voice.default) ??
          english[0] ??
          null;
      } catch {
        voiceRef.current = null;
      }
    };
    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
  }, [ttsSupported]);

  const speak = useCallback(
    (text: string) => {
      if (!ttsSupported || muteRef.current) return;
      const clean = toSpeakable(text);
      if (!clean) return;
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(clean);
        utterance.lang = 'en-US';
        utterance.rate = 1.02;
        utterance.pitch = 1;
        if (voiceRef.current) utterance.voice = voiceRef.current;
        utterance.onstart = () => setSpeaking(true);
        utterance.onend = () => setSpeaking(false);
        utterance.onerror = () => setSpeaking(false);
        utteranceRef.current = utterance;
        window.speechSynthesis.speak(utterance);
      } catch {
        setSpeaking(false);
      }
    },
    [ttsSupported]
  );

  const cancelSpeech = useCallback(() => {
    if (ttsSupported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore cancellation failures.
      }
    }
    setSpeaking(false);
  }, [ttsSupported]);

  const stopListening = useCallback(() => {
    const recognition = recognitionRef.current;
    if (recognition) {
      try {
        recognition.stop();
      } catch {
        // Ignore stop failures.
      }
    }
  }, []);

  const startListening = useCallback(
    (onFinal: (text: string) => void) => {
      const Ctor = getRecognitionCtor();
      if (!sttSupported || !Ctor) {
        setVoiceError('Voice input is not available in this browser. Type what the caller says instead.');
        return;
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore abort failures.
        }
        recognitionRef.current = null;
      }
      finalRef.current = '';
      onFinalRef.current = onFinal;
      setInterim('');
      setVoiceError(null);

      const recognition = new Ctor();
      recognition.lang = 'en-US';
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      recognition.onresult = (event: any) => {
        let finalText = finalRef.current;
        let interimText = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const transcript = result[0]?.transcript ?? '';
          if (result.isFinal) finalText += transcript;
          else interimText += transcript;
        }
        finalRef.current = finalText;
        setInterim(interimText || finalText);
      };
      recognition.onerror = (event: any) => {
        const messages: Record<string, string> = {
          'not-allowed': 'Microphone access was blocked. Type what the caller says instead.',
          'service-not-allowed': 'Microphone access is not allowed here. Type what the caller says instead.',
          'no-speech': 'I did not hear anything. Try the microphone again or type instead.',
          'audio-capture': 'No microphone was found. Type what the caller says instead.',
          network: 'Speech recognition needs a network connection. Type instead.',
          aborted: ''
        };
        const message = messages[event.error] ?? 'Voice input had a problem. Type instead.';
        if (message) setVoiceError(message);
        setListening(false);
        recognitionRef.current = null;
        const text = finalRef.current.trim();
        finalRef.current = '';
        setInterim('');
        if (event.error !== 'aborted' && event.error !== 'no-speech' && text) onFinalRef.current?.(text);
      };
      recognition.onend = () => {
        setListening(false);
        recognitionRef.current = null;
        const text = finalRef.current.trim();
        finalRef.current = '';
        setInterim('');
        if (text) onFinalRef.current?.(text);
      };
      recognitionRef.current = recognition;
      try {
        recognition.start();
        setListening(true);
      } catch {
        recognitionRef.current = null;
        setListening(false);
        setVoiceError('Voice input could not start. Try again or type instead.');
      }
    },
    [sttSupported]
  );

  useEffect(() => {
    return () => {
      try {
        window.speechSynthesis?.cancel();
      } catch {
        // Ignore cleanup failures.
      }
      try {
        recognitionRef.current?.abort();
      } catch {
        // Ignore cleanup failures.
      }
    };
  }, []);

  const toggleMuted = useCallback(() => {
    setMuted((previous) => {
      if (!previous) cancelSpeech();
      return !previous;
    });
  }, [cancelSpeech]);

  const clearVoiceError = useCallback(() => setVoiceError(null), []);

  return {
    ttsSupported,
    sttSupported,
    speaking,
    listening,
    interim,
    muted,
    toggleMuted,
    voiceError,
    clearVoiceError,
    speak,
    cancelSpeech,
    startListening,
    stopListening
  };
}
