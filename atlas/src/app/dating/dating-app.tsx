"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";

type Profile = {
  id: string;
  display_name: string;
  birth_date: string;
  bio: string;
  city: string | null;
  country_code: string | null;
};
type Candidate = {
  id: string;
  displayName: string;
  age: number;
  bio: string;
  city: string | null;
  countryCode: string | null;
};
type Match = {
  id: string;
  peer_profile_id: string;
  peer_display_name: string;
  peer_city: string | null;
  last_message: string | null;
  last_message_at: string | null;
};
type Message = {
  id: string;
  sender_profile_id: string;
  body: string;
  created_at: string;
};

type Tab = "discover" | "matches" | "profile";

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      typeof data.message === "string"
        ? data.message
        : typeof data.error === "string"
          ? data.error
          : "İşlem tamamlanamadı. Lütfen tekrar dene.";
    throw new Error(message);
  }
  return data as T;
}

const inputClass =
  "mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100";
const buttonClass =
  "inline-flex items-center justify-center rounded-xl px-4 py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50";

export function DatingApp() {
  const [tab, setTab] = useState<Tab>("discover");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [selectedMatch, setSelectedMatch] = useState<Match | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [messageDraft, setMessageDraft] = useState("");
  const [form, setForm] = useState({
    displayName: "",
    birthDate: "",
    bio: "",
    city: "",
    countryCode: "TR",
  });
  const [cityFilter, setCityFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const loadProfile = useCallback(async (): Promise<Profile | null> => {
    const data = await requestJson<{ profile: Profile | null }>("/api/dating/profile");
    setProfile(data.profile);
    if (data.profile) {
      setForm({
        displayName: data.profile.display_name,
        birthDate: data.profile.birth_date,
        bio: data.profile.bio ?? "",
        city: data.profile.city ?? "",
        countryCode: data.profile.country_code ?? "TR",
      });
    }
    return data.profile;
  }, []);

  const loadCandidates = useCallback(async () => {
    const params = new URLSearchParams({ limit: "20" });
    if (cityFilter.trim()) params.set("city", cityFilter.trim());
    const data = await requestJson<{ profiles: Candidate[] }>(
      `/api/dating/discover?${params.toString()}`
    );
    setCandidates(data.profiles);
  }, [cityFilter]);

  const loadMatches = useCallback(async () => {
    const data = await requestJson<{ matches: Match[] }>("/api/dating/matches");
    setMatches(data.matches);
  }, []);

  const refresh = useCallback(async () => {
    setError("");
    setLoading(true);
    try {
      const loadedProfile = await loadProfile();
      if (loadedProfile) {
        await loadCandidates();
        await loadMatches();
      } else {
        setCandidates([]);
        setMatches([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Veriler yüklenemedi.");
    } finally {
      setLoading(false);
    }
  }, [loadCandidates, loadMatches, loadProfile]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const openChat = async (match: Match) => {
    setSelectedMatch(match);
    setError("");
    try {
      const data = await requestJson<{ messages: Message[] }>(
        `/api/dating/messages?matchId=${encodeURIComponent(match.id)}`
      );
      setMessages(data.messages);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Mesajlar yüklenemedi.");
    }
  };

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await requestJson("/api/dating/profile", {
        method: "PUT",
        body: JSON.stringify({
          ...form,
          city: form.city || null,
          countryCode: form.countryCode || null,
        }),
      });
      await loadProfile();
      setNotice("Profilin kaydedildi.");
      setTab("discover");
      await loadCandidates();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Profil kaydedilemedi.");
    } finally {
      setSaving(false);
    }
  };

  const like = async (candidate: Candidate) => {
    setBusyId(candidate.id);
    setError("");
    try {
      const result = await requestJson<{ matched: boolean; match?: { id: string } }>(
        "/api/dating/likes",
        { method: "POST", body: JSON.stringify({ targetProfileId: candidate.id }) }
      );
      setCandidates((items) => items.filter((item) => item.id !== candidate.id));
      setNotice(result.matched ? "Karşılıklı beğeni! Eşleştiniz." : "Beğeni gönderildi.");
      await loadMatches();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Beğeni gönderilemedi.");
    } finally {
      setBusyId("");
    }
  };

  const sendMessage = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedMatch || !messageDraft.trim()) return;
    setSaving(true);
    setError("");
    try {
      const data = await requestJson<{ message: Message }>("/api/dating/messages", {
        method: "POST",
        body: JSON.stringify({ matchId: selectedMatch.id, body: messageDraft.trim() }),
      });
      setMessages((items) => [...items, data.message]);
      setMessageDraft("");
      await loadMatches();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Mesaj gönderilemedi.");
    } finally {
      setSaving(false);
    }
  };

  const report = async (candidate: Candidate | Match) => {
    const targetProfileId = "peer_profile_id" in candidate ? candidate.peer_profile_id : candidate.id;
    if (!window.confirm("Bu profili uygunsuz davranış nedeniyle bildirmek istiyor musun?")) return;
    setError("");
    try {
      await requestJson("/api/dating/reports", {
        method: "POST",
        body: JSON.stringify({ targetProfileId, reason: "OTHER", details: "" }),
      });
      setNotice("Bildirimin alındı. Teşekkür ederiz.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bildirim gönderilemedi.");
    }
  };

  const block = async (candidate: Candidate | Match) => {
    const targetProfileId = "peer_profile_id" in candidate ? candidate.peer_profile_id : candidate.id;
    if (!window.confirm("Bu kişiyi engellemek istediğine emin misin?")) return;
    setError("");
    try {
      await requestJson("/api/dating/blocks", {
        method: "POST",
        body: JSON.stringify({ targetProfileId }),
      });
      setCandidates((items) => items.filter((item) => item.id !== targetProfileId));
      setMatches((items) => items.filter((item) => item.peer_profile_id !== targetProfileId));
      setSelectedMatch(null);
      setNotice("Kişi engellendi.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Engelleme yapılamadı.");
    }
  };

  return (
    <div className="mx-auto min-h-full w-full max-w-5xl pb-10">
      <header className="mb-6 rounded-3xl bg-gradient-to-br from-indigo-950 via-slate-900 to-slate-800 px-6 py-7 text-white shadow-lg sm:px-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.25em] text-indigo-200">CEVORYN</p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Gerçek bağlar, güzel başlangıçlar.</h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-slate-300">
              Kendin ol. Saygıyla tanış. Güvenli ve anlamlı sohbetler kur.
            </p>
          </div>
          <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-3 text-xs text-indigo-100">
            <span className="block text-lg font-bold text-white">18+</span>
            Yalnızca yetişkinler
          </div>
        </div>
        <nav className="mt-7 flex flex-wrap gap-2" aria-label="Dating menüsü">
          {([
            ["discover", "Keşfet"],
            ["matches", "Eşleşmeler"],
            ["profile", "Profilim"],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => { setTab(key); setSelectedMatch(null); setNotice(""); }}
              className={`rounded-full px-5 py-2.5 text-sm font-semibold transition ${tab === key ? "bg-white text-slate-950" : "bg-white/10 text-white hover:bg-white/20"}`}
            >
              {label}{key === "matches" ? ` (${matches.length})` : ""}
            </button>
          ))}
        </nav>
      </header>

      {notice && <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}
      {error && <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}

      {!profile && !loading && tab !== "profile" && (
        <section className="mb-5 rounded-2xl border border-indigo-200 bg-indigo-50 p-5">
          <h2 className="font-semibold text-indigo-950">Önce profilini oluşturalım</h2>
          <p className="mt-1 text-sm text-indigo-800">Keşfetmeye başlamak için yetişkin profil bilgilerini kaydet.</p>
          <button className={`${buttonClass} mt-3 bg-indigo-700 text-white hover:bg-indigo-800`} onClick={() => setTab("profile")}>Profil oluştur</button>
        </section>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">Dating alanı yükleniyor…</div>
      ) : tab === "profile" ? (
        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
          <h2 className="text-xl font-bold text-slate-950">Profil bilgilerin</h2>
          <p className="mt-1 text-sm text-slate-500">Doğru ve saygılı bilgiler kullan. Doğum tarihi yalnızca 18 yaş ve üzeri hesaplara izin vermek için kullanılır.</p>
          <form onSubmit={saveProfile} className="mt-6 grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium text-slate-700">Görünen ad<input className={inputClass} required minLength={2} maxLength={40} value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} /></label>
            <label className="text-sm font-medium text-slate-700">Doğum tarihi<input className={inputClass} type="date" required value={form.birthDate} onChange={(e) => setForm({ ...form, birthDate: e.target.value })} /></label>
            <label className="text-sm font-medium text-slate-700">Şehir<input className={inputClass} maxLength={100} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder="Örn. Ankara" /></label>
            <label className="text-sm font-medium text-slate-700">Ülke kodu<input className={inputClass} maxLength={2} value={form.countryCode} onChange={(e) => setForm({ ...form, countryCode: e.target.value.toUpperCase() })} /></label>
            <label className="text-sm font-medium text-slate-700 sm:col-span-2">Kendinden bahset<textarea className={inputClass} rows={4} maxLength={500} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} placeholder="İlgi alanların, hayata bakışın…" /></label>
            <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
              <span className="text-xs text-slate-500">{form.bio.length}/500</span>
              <button className={`${buttonClass} bg-indigo-700 text-white hover:bg-indigo-800`} disabled={saving}>{saving ? "Kaydediliyor…" : "Profili kaydet"}</button>
            </div>
          </form>
        </section>
      ) : tab === "discover" ? (
        <section>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div><h2 className="text-xl font-bold text-slate-950">Yeni insanlarla tanış</h2><p className="mt-1 text-sm text-slate-500">Sana uygun profilleri keşfet.</p></div>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void loadCandidates(); }}>
              <input aria-label="Şehir filtresi" className="w-36 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm" placeholder="Şehir" value={cityFilter} onChange={(e) => setCityFilter(e.target.value)} />
              <button className={`${buttonClass} bg-slate-900 py-2 text-white`}>Filtrele</button>
            </form>
          </div>
          {!profile ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Profilini oluşturmadan keşfetmeye başlayamazsın.</div>
          ) : candidates.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center"><p className="font-semibold text-slate-800">Şimdilik yeni profil yok</p><p className="mt-1 text-sm text-slate-500">Biraz sonra tekrar kontrol edebilirsin.</p><button className={`${buttonClass} mt-4 bg-slate-900 text-white`} onClick={() => void loadCandidates()}>Yenile</button></div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {candidates.map((candidate) => (
                <article key={candidate.id} className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
                  <div className="flex h-36 items-end bg-gradient-to-br from-indigo-100 via-violet-100 to-rose-100 p-5">
                    <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white/80 text-2xl font-bold text-indigo-800 shadow-sm">{candidate.displayName.slice(0,1).toUpperCase()}</div>
                  </div>
                  <div className="p-5">
                    <h3 className="text-lg font-bold text-slate-950">{candidate.displayName}, {candidate.age}</h3>
                    <p className="mt-1 text-xs font-medium text-slate-500">{candidate.city || "Konum belirtilmedi"}{candidate.countryCode ? ` · ${candidate.countryCode}` : ""}</p>
                    <p className="mt-3 min-h-12 whitespace-pre-wrap text-sm leading-6 text-slate-700">{candidate.bio || "Henüz kendinden bahsetmemiş."}</p>
                    <div className="mt-5 flex flex-wrap gap-2">
                      <button disabled={busyId === candidate.id} onClick={() => void like(candidate)} className={`${buttonClass} flex-1 bg-indigo-700 text-white hover:bg-indigo-800`}>{busyId === candidate.id ? "Gönderiliyor…" : "♥ Beğen"}</button>
                      <button onClick={() => void report(candidate)} className={`${buttonClass} border border-slate-200 text-slate-600 hover:bg-slate-50`}>Bildir</button>
                      <button onClick={() => void block(candidate)} className={`${buttonClass} border border-slate-200 text-slate-600 hover:bg-slate-50`}>Engelle</button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : (
        <section>
          <h2 className="mb-4 text-xl font-bold text-slate-950">Karşılıklı eşleşmelerin</h2>
          {selectedMatch ? (
            <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div><button onClick={() => setSelectedMatch(null)} className="text-xs font-semibold text-indigo-700">← Eşleşmelere dön</button><h3 className="mt-1 text-lg font-bold text-slate-950">{selectedMatch.peer_display_name}</h3></div>
                <div className="flex items-center gap-3">
                  <button onClick={() => void report(selectedMatch)} className="text-xs font-semibold text-slate-600">Bildir</button>
                  <button onClick={() => void block(selectedMatch)} className="text-xs font-semibold text-rose-700">Engelle</button>
                </div>
              </div>
              <div className="my-4 flex min-h-64 flex-col gap-2">
                {messages.length === 0 ? <p className="m-auto text-sm text-slate-400">İlk mesajı sen gönder.</p> : messages.map((message) => (
                  <div key={message.id} className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${message.sender_profile_id === profile?.id ? "ml-auto bg-indigo-700 text-white" : "mr-auto bg-slate-100 text-slate-800"}`}>{message.body}<span className="mt-1 block text-[10px] opacity-65">{new Date(message.created_at).toLocaleString("tr-TR")}</span></div>
                ))}
              </div>
              <form onSubmit={sendMessage} className="flex gap-2 border-t border-slate-100 pt-4">
                <input className="min-w-0 flex-1 rounded-xl border border-slate-200 px-4 py-3 text-sm" maxLength={2000} value={messageDraft} onChange={(e) => setMessageDraft(e.target.value)} placeholder="Saygılı bir merhaba de…" />
                <button disabled={saving || !messageDraft.trim()} className={`${buttonClass} bg-indigo-700 text-white`}>Gönder</button>
              </form>
            </div>
          ) : matches.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center"><p className="font-semibold text-slate-800">Henüz eşleşmen yok</p><p className="mt-1 text-sm text-slate-500">Keşfet bölümünde beğenilerini gönder. Karşılıklı beğenide sohbet açılır.</p><button className={`${buttonClass} mt-4 bg-indigo-700 text-white`} onClick={() => setTab("discover")}>Profilleri keşfet</button></div>
          ) : (
            <div className="grid gap-3">
              {matches.map((match) => (
                <button key={match.id} onClick={() => void openChat(match)} className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-indigo-300 hover:shadow-sm">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-100 text-lg font-bold text-indigo-800">{match.peer_display_name.slice(0,1).toUpperCase()}</span>
                  <span className="min-w-0 flex-1"><strong className="block text-sm text-slate-950">{match.peer_display_name}</strong><span className="mt-1 block truncate text-xs text-slate-500">{match.last_message || match.peer_city || "Sohbete başla"}</span></span>
                  <span className="text-indigo-700">›</span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}
      <footer className="mt-10 border-t border-slate-200 pt-4 text-center text-xs leading-5 text-slate-500">
        Güvenliğin önemli. Rahatsız edici davranışları bildir veya engelle. CEVORYN Dating yalnızca 18 yaş ve üzeri yetişkinler içindir.
      </footer>
    </div>
  );
}
