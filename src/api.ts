async function handleResponse(r: Response) {
  let text: string;
  try {
    text = await r.text();
  } catch {
    throw new Error("Network error — could not read server response");
  }

  if (!r.ok) {
    // Try to parse backend error JSON if any
    try {
      const data = JSON.parse(text);
      throw new Error(data.detail || JSON.stringify(data));
    } catch {
      throw new Error(text || `HTTP ${r.status}`);
    }
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Server returned invalid JSON: ${text.slice(0, 200)}`);
  }
}

export async function analyze(transcript: string, language = "en") {
  const r = await fetch("http://127.0.0.1:8000/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ transcript, language })
  });
  return handleResponse(r);
}

export async function refine(section: string, instruction: string) {
  const form = new FormData();
  form.append("section", section);
  form.append("instruction", instruction);
  const r = await fetch("http://127.0.0.1:8000/refine", { method: "POST", body: form });
  return handleResponse(r);
}

export async function upload(file: File) {
  const form = new FormData();
  form.append("file", file);
  const r = await fetch("http://127.0.0.1:8000/upload", { method: "POST", body: form });
  return handleResponse(r);
}
export async function uploadAudio(blob: Blob, filename = "recording.webm") {
  const form = new FormData();
  form.append("file", new File([blob], filename, { type: blob.type || "audio/webm" }));
  const r = await fetch("http://127.0.0.1:8000/upload_audio", { method: "POST", body: form });
  if (!r.ok) throw new Error(await r.text());
  return r.json();
}
