import { postApi } from './api.ts';
import { blobToBase64, pickSupportedAudioMime } from './coachStream.ts';

const TARGET_SAMPLE_RATE = 16_000;
const LIVE_CHUNK_MS = 3_500;
const MIN_STOP_BYTES = 11_000; // ~0.34s @ 16kHz mono 16-bit PCM

function downsampleTo16kHz(samples: Float32Array, inputRate: number): Int16Array {
  if (inputRate === TARGET_SAMPLE_RATE) {
    const out = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
      const clamped = Math.max(-1, Math.min(1, samples[i]));
      out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    }
    return out;
  }

  const ratio = inputRate / TARGET_SAMPLE_RATE;
  const newLength = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Int16Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += samples[j];
      count++;
    }
    const avg = count > 0 ? sum / count : 0;
    const clamped = Math.max(-1, Math.min(1, avg));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  return out;
}

function encodeWavBlob(pcmChunks: Int16Array[], sampleRate = TARGET_SAMPLE_RATE): Blob {
  let totalSamples = 0;
  for (const chunk of pcmChunks) {
    totalSamples += chunk.length;
  }
  const dataBytes = totalSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); // PCM subchunk size
  view.setUint16(20, 1, true); // Linear PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (const chunk of pcmChunks) {
    for (let i = 0; i < chunk.length; i++) {
      view.setInt16(offset, chunk[i], true);
      offset += 2;
    }
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export interface LiveDictationSession {
  stop: () => Promise<void>;
  abort: () => void;
}

export interface StartLiveDictationOptions {
  languageCode?: string;
  onChunkTranscript: (text: string) => void;
  onChunkPending?: (pending: boolean) => void;
  onError?: (message: string) => void;
}

/**
 * Starts live Sarvam Dictate capture.
 * Uses 16 kHz mono WAV segments so text updates cleanly in real time while speaking,
 * with automatic fallback to MediaRecorder if WebAudio is unavailable.
 */
export async function startLiveDictation({
  languageCode = 'auto',
  onChunkTranscript,
  onChunkPending,
  onError,
}: StartLiveDictationOptions): Promise<LiveDictationSession> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices?.getUserMedia
  ) {
    throw new Error('Voice dictation is not supported in this browser.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;

  // Fallback path if WebAudio AudioContext isn't available
  if (!AudioCtx && typeof MediaRecorder !== 'undefined') {
    const mimeType = pickSupportedAudioMime();
    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.start();

    let stopped = false;
    return {
      abort: () => {
        stopped = true;
        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            // ignore
          }
        }
        stream.getTracks().forEach((t) => t.stop());
      },
      stop: () =>
        new Promise<void>((resolve) => {
          if (stopped) {
            resolve();
            return;
          }
          stopped = true;
          recorder.onstop = async () => {
            stream.getTracks().forEach((t) => t.stop());
            const actualMime = (recorder.mimeType || mimeType || 'audio/webm').split(';')[0].trim();
            const blob = new Blob(chunks, { type: actualMime });
            if (blob.size < 256) {
              onError?.('Recording was too short. Try speaking a bit longer.');
              resolve();
              return;
            }
            onChunkPending?.(true);
            try {
              const audioBase64 = await blobToBase64(blob);
              const data = await postApi<{ transcript?: unknown }>(
                '/api/voice',
                {
                  audioBase64,
                  mimeType: actualMime,
                  languageCode,
                  longRecording: blob.size > 2_000_000,
                },
                120_000
              );
              const transcript = typeof data.transcript === 'string' ? data.transcript.trim() : '';
              if (transcript) onChunkTranscript(transcript);
            } catch (err) {
              onError?.(err instanceof Error ? err.message : 'Unable to transcribe audio.');
            } finally {
              onChunkPending?.(false);
              resolve();
            }
          };
          if (recorder.state !== 'inactive') recorder.stop();
          else resolve();
        }),
    };
  }

  if (!AudioCtx) {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error('Voice dictation is not supported in this browser.');
  }

  const audioCtx = new AudioCtx();
  const source = audioCtx.createMediaStreamSource(stream);
  const processor = audioCtx.createScriptProcessor(4096, 1, 1);

  let pcmBuffer: Int16Array[] = [];
  let inFlight: Promise<void> = Promise.resolve();
  let stopped = false;
  let aborted = false;
  let gotAnyText = false;

  const flushSegment = (isFinal: boolean) => {
    if (aborted || pcmBuffer.length === 0) return;
    const batch = pcmBuffer;
    pcmBuffer = [];
    const blob = encodeWavBlob(batch, TARGET_SAMPLE_RATE);
    if (blob.size < MIN_STOP_BYTES) return;

    inFlight = inFlight.then(async () => {
      if (aborted) return;
      onChunkPending?.(true);
      try {
        const audioBase64 = await blobToBase64(blob);
        const data = await postApi<{ transcript?: unknown; silent?: boolean }>('/api/voice', {
          audioBase64,
          mimeType: 'audio/wav',
          languageCode,
          liveChunk: !isFinal || gotAnyText,
        });
        const transcript = typeof data.transcript === 'string' ? data.transcript.trim() : '';
        if (transcript) {
          gotAnyText = true;
          onChunkTranscript(transcript);
        }
      } catch (err) {
        if (!isFinal) {
          // Keep live stream going cleanly; surface meaningful server errors
          onError?.(err instanceof Error ? err.message : 'Dictation connection interrupted.');
        } else if (!gotAnyText) {
          onError?.(err instanceof Error ? err.message : 'Could not detect speech in that clip.');
        }
      } finally {
        onChunkPending?.(false);
      }
    });
  };

  processor.onaudioprocess = (event) => {
    if (stopped || aborted) return;
    const input = event.inputBuffer.getChannelData(0);
    // Check if audio has actual signal or is captured cleanly
    pcmBuffer.push(downsampleTo16kHz(input, audioCtx.sampleRate));
  };

  source.connect(processor);
  processor.connect(audioCtx.destination);

  const timer = window.setInterval(() => {
    if (!stopped && !aborted) {
      flushSegment(false);
    }
  }, LIVE_CHUNK_MS);

  const cleanupAudio = () => {
    window.clearInterval(timer);
    try {
      processor.disconnect();
      source.disconnect();
    } catch {
      // ignore
    }
    stream.getTracks().forEach((t) => t.stop());
    void audioCtx.close().catch(() => {});
  };

  return {
    abort: () => {
      aborted = true;
      stopped = true;
      cleanupAudio();
    },
    stop: async () => {
      if (stopped) return;
      stopped = true;
      cleanupAudio();
      flushSegment(true);
      await inFlight;
    },
  };
}

/** Transcribes a user-selected audio file (supports long recordings up to 18 MB / 1 hr via Sarvam Dictate Jobs). */
export async function transcribeLongAudioFile(
  file: File,
  languageCode = 'auto'
): Promise<{ transcript: string; languageCode: string | null }> {
  const MAX_BYTES = 18 * 1024 * 1024;
  if (file.size === 0) {
    throw new Error('That audio file is empty.');
  }
  if (file.size > MAX_BYTES) {
    throw new Error('Audio file must be under 18 MB.');
  }

  let mimeType = (file.type || '').split(';')[0].trim().toLowerCase();
  if (!mimeType || mimeType === 'application/octet-stream') {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const extMap: Record<string, string> = {
      wav: 'audio/wav',
      mp3: 'audio/mpeg',
      m4a: 'audio/mp4',
      aac: 'audio/aac',
      ogg: 'audio/ogg',
      opus: 'audio/ogg',
      webm: 'audio/webm',
      flac: 'audio/flac',
    };
    mimeType = extMap[ext] ?? 'audio/mpeg';
  }

  const audioBase64 = await blobToBase64(file);
  const data = await postApi<{ transcript?: unknown; languageCode?: string | null }>(
    '/api/voice',
    {
      audioBase64,
      mimeType,
      languageCode,
      longRecording: true,
    },
    120_000
  );

  const transcript = typeof data.transcript === 'string' ? data.transcript.trim() : '';
  if (!transcript) {
    throw new Error('No speech was detected in that audio file.');
  }
  return {
    transcript,
    languageCode: data.languageCode ?? null,
  };
}
