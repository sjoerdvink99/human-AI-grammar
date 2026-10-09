// Describer view (human_2): P3 [human_2 generate] r9 voice note, [tool translate] r9 -> r10 transcript.
const $ = (id) => document.getElementById(id);
const sessionId = new URLSearchParams(location.search).get('s');
const TOPIC_QUESTIONS = {
  people: 'Who is in the image? Describe the people, their appearance and expressions.',
  setting: 'Where is this? Describe the setting and background.',
  action: 'What is happening in the image?',
  text: 'Is there any text, signs or numbers in the image? Read them out.',
  colors_mood: 'Describe the colors, the lighting and the mood.',
  missing: 'What would someone who cannot see this image need to know that is easy to miss?',
};

let session = null;
let recorder = null, chunks = [], audioBlob = null, recognition = null, finalText = '';

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
if (!SR) $('stt-warning').hidden = false;

async function poll() {
  try {
    const res = await fetch(`/api/sessions/${sessionId}`);
    if (!res.ok) throw new Error((await res.json()).error);
    session = await res.json();
    render();
  } catch (e) { $('error').textContent = e.message; }
  setTimeout(poll, 3000);
}

function render() {
  $('image').src = session.imageUrl;
  const req = session.request;
  if (!req) { $('question').textContent = 'Waiting for a question…'; $('recorder').hidden = true; return; }
  $('question').textContent = TOPIC_QUESTIONS[req.topic] || req.topic;
  const answered = session.voiceNotes.at(-1)?.at > req.at; // this question already has a voice note
  $('recorder').hidden = answered;
  $('sent').hidden = !answered;
}

// ---- recording (r9) with live recognition (r10) ----
$('record').onclick = async () => {
  if (recorder && recorder.state === 'recording') return stop();
  $('error').textContent = '';
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch { $('error').textContent = 'Microphone not available. You can still type your answer.'; return; }
  chunks = []; audioBlob = null; finalText = $('transcript').value ? $('transcript').value.trim() + ' ' : '';
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  recorder.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    audioBlob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
    $('playback').src = URL.createObjectURL(audioBlob);
    $('playback').hidden = false;
    updateSend();
  };
  recorder.start();
  if (SR) {
    recognition = new SR();
    recognition.continuous = true; recognition.interimResults = true;
    recognition.lang = navigator.language || 'en-US';
    recognition.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript.trim() + ' ';
        else interim += r[0].transcript;
      }
      $('transcript').value = (finalText + interim).trim();
      updateSend();
    };
    recognition.onerror = (e) => { if (e.error !== 'no-speech') $('rec-status').textContent = `Recognition: ${e.error}`; };
    recognition.onend = () => { if (recorder?.state === 'recording') try { recognition.start(); } catch {} };
    recognition.start();
  }
  $('record').textContent = '■ Stop'; $('record').classList.add('recording');
  $('rec-status').textContent = 'Recording…';
};

function stop() {
  recorder.stop();
  recognition?.stop();
  $('record').textContent = '● Record again'; $('record').classList.remove('recording');
  $('rec-status').textContent = 'Recorded. Check the transcript, then send.';
}

function updateSend() { $('send').disabled = !$('transcript').value.trim() || recorder?.state === 'recording'; }
$('transcript').addEventListener('input', updateSend);

$('send').onclick = async () => {
  $('send').disabled = true; $('error').textContent = '';
  try {
    let audioBase64 = null;
    if (audioBlob) {
      const buf = new Uint8Array(await audioBlob.arrayBuffer());
      let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      audioBase64 = btoa(bin);
    }
    const res = await fetch(`/api/sessions/${sessionId}/voice`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audioBase64, mime: audioBlob?.type, transcript: $('transcript').value }),
    });
    if (!res.ok) throw new Error((await res.json()).error);
    session.voiceNotes.push(await res.json());
    $('transcript').value = ''; $('playback').hidden = true; audioBlob = null;
    $('record').textContent = '● Record'; $('rec-status').textContent = '';
    render();
  } catch (e) { $('error').textContent = e.message; updateSend(); }
};

if (!sessionId) $('question').textContent = 'This link is missing its session id.';
else poll();
