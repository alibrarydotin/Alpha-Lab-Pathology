import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, CheckCircle2, AlertCircle, Globe, MessageSquare, FileText, HelpCircle, Settings2 } from 'lucide-react';
import { authFetch } from '../../lib/firebase';
import { useAppState } from '../../contexts/AppStateContext';

interface CmsBlockRow {
  id: number;
  blockKey: string;
  titleEn: string;
  titleHi: string;
  bodyEn: string;
  bodyHi: string;
  metaJson: Record<string, unknown>;
  published: boolean;
}

interface BlogRow {
  id: number;
  slug: string;
  category: string;
  titleEn: string;
  titleHi: string;
  excerptEn: string;
  bodyEn: string;
  authorName: string;
  published: boolean;
}

interface FaqRow {
  id: number;
  category: string;
  questionEn: string;
  questionHi: string;
  answerEn: string;
  answerHi: string;
  sortOrder: number;
  published: boolean;
}

interface FeedbackRow {
  id: number;
  patientName: string;
  city: string;
  rating: number;
  comment: string;
  orderRef: string | null;
  verifiedVisit: boolean;
  approved: boolean;
  createdAt: string;
}

interface EnquiryRow {
  id: number;
  enquiryNumber: string;
  enquiryType: string;
  fullName: string;
  phone: string;
  city: string;
  preferredDate: string | null;
  preferredSlot: string | null;
  message: string;
  status: string;
  assignedToName: string | null;
  staffNotes: string | null;
  createdAt: string;
}

export function WebsiteCmsModule() {
  const { demoMode } = useAppState();
  const [tab, setTab] = useState<'enquiries' | 'blog' | 'faqs' | 'feedback' | 'config'>('enquiries');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; msg: string } | null>(null);
  const [enquiries, setEnquiries] = useState<EnquiryRow[]>([]);
  const [posts, setPosts] = useState<BlogRow[]>([]);
  const [faqs, setFaqs] = useState<FaqRow[]>([]);
  const [feedback, setFeedback] = useState<FeedbackRow[]>([]);
  const [blocks, setBlocks] = useState<CmsBlockRow[]>([]);

  // Blog draft state
  const [postCat, setPostCat] = useState('Clinical Quality');
  const [postTitleEn, setPostTitleEn] = useState('');
  const [postExcerptEn, setPostExcerptEn] = useState('');
  const [postBodyEn, setPostBodyEn] = useState('');
  const [postAuthor, setPostAuthor] = useState('Clinical Editorial Desk');
  const [postPublished, setPostPublished] = useState(true);

  // FAQ draft state
  const [faqCat, setFaqCat] = useState('Booking');
  const [faqQEn, setFaqQEn] = useState('');
  const [faqQHi, setFaqQHi] = useState('');
  const [faqAEn, setFaqAEn] = useState('');
  const [faqAHi, setFaqAHi] = useState('');

  // CMS block editor state
  const [blockKey, setBlockKey] = useState('contact');
  const [blkTitleEn, setBlkTitleEn] = useState('Contact & Social Links');
  const [blkTitleHi, setBlkTitleHi] = useState('संपर्क और सोशल लिंक');
  const [blkBodyEn, setBlkBodyEn] = useState('');
  const [blkBodyHi, setBlkBodyHi] = useState('');
  const [cfgPhone, setCfgPhone] = useState('+91-11-4092-8800');
  const [cfgEmail, setCfgEmail] = useState('care@alphalabpathology.in');
  const [cfgWhatsapp, setCfgWhatsapp] = useState('911140928800');
  const [cfgGbp, setCfgGbp] = useState('');
  const [cfgLinkedin, setCfgLinkedin] = useState('');
  const [cfgInstagram, setCfgInstagram] = useState('');

  const load = useCallback(async () => {
    if (demoMode) return;
    setLoading(true);
    try {
      const res = await authFetch('/api/cms/bootstrap');
      const data = await res.json();
      if (res.ok && data.ok) {
        setEnquiries(data.enquiries ?? []);
        setPosts(data.posts ?? []);
        setFaqs(data.faqs ?? []);
        setFeedback(data.feedback ?? []);
        setBlocks(data.blocks ?? []);
      }
    } catch (err) {
      setNotice({ ok: false, msg: err instanceof Error ? err.message : 'Unable to load CMS data.' });
    } finally {
      setLoading(false);
    }
  }, [demoMode]);

  useEffect(() => {
    void load();
  }, [load]);

  if (demoMode) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-lg p-5 text-xs text-amber-950 space-y-1">
        <div className="font-bold">Sign In Required for Live Website CMS &amp; Enquiries</div>
        <p>
          Website CMS blocks, published blog posts, moderated patient feedback, and public enquiry management are stored securely in Cloud SQL PostgreSQL with Row-Level Security. Exit Demo Sandbox and sign in with an authorized admin account to manage live content.
        </p>
      </div>
    );
  }

  const updateEnquiryStatus = async (id: number, status: string) => {
    setNotice(null);
    const res = await authFetch(`/api/cms/enquiries/${id}/update`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (res.ok && data.ok) {
      setNotice({ ok: true, msg: `Enquiry updated to ${status}.` });
      void load();
    } else {
      setNotice({ ok: false, msg: data.error || 'Could not update enquiry.' });
    }
  };

  const handleSavePost = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const res = await authFetch('/api/cms/blog', {
      method: 'POST',
      body: JSON.stringify({
        category: postCat,
        titleEn: postTitleEn,
        excerptEn: postExcerptEn,
        bodyEn: postBodyEn,
        authorName: postAuthor,
        published: postPublished,
      }),
    });
    const data = await res.json();
    if (res.ok && data.ok) {
      setNotice({ ok: true, msg: 'Blog article saved.' });
      setPostTitleEn('');
      setPostExcerptEn('');
      setPostBodyEn('');
      void load();
    } else {
      setNotice({ ok: false, msg: data.error || 'Could not save blog article.' });
    }
  };

  const handleSaveFaq = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const res = await authFetch('/api/cms/faqs', {
      method: 'POST',
      body: JSON.stringify({
        category: faqCat,
        questionEn: faqQEn,
        questionHi: faqQHi,
        answerEn: faqAEn,
        answerHi: faqAHi,
        published: true,
      }),
    });
    const data = await res.json();
    if (res.ok && data.ok) {
      setNotice({ ok: true, msg: 'FAQ published.' });
      setFaqQEn('');
      setFaqQHi('');
      setFaqAEn('');
      setFaqAHi('');
      void load();
    } else {
      setNotice({ ok: false, msg: data.error || 'Could not save FAQ.' });
    }
  };

  const handleModerateFeedback = async (id: number, approved: boolean) => {
    setNotice(null);
    const res = await authFetch(`/api/cms/feedback/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ approved, verifiedVisit: approved }),
    });
    const data = await res.json();
    if (res.ok && data.ok) {
      setNotice({ ok: true, msg: approved ? 'Feedback approved for public display.' : 'Feedback hidden from public site.' });
      void load();
    } else {
      setNotice({ ok: false, msg: data.error || 'Moderation failed.' });
    }
  };

  const handleSaveBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const metaJson =
      blockKey === 'contact'
        ? {
            phone: cfgPhone,
            email: cfgEmail,
            whatsapp: cfgWhatsapp,
            gbpUrl: cfgGbp,
            linkedinUrl: cfgLinkedin,
            instagramUrl: cfgInstagram,
          }
        : {};
    const res = await authFetch('/api/cms/blocks', {
      method: 'POST',
      body: JSON.stringify({
        blockKey,
        titleEn: blkTitleEn,
        titleHi: blkTitleHi,
        bodyEn: blkBodyEn,
        bodyHi: blkBodyHi,
        metaJson,
        published: true,
      }),
    });
    const data = await res.json();
    if (res.ok && data.ok) {
      setNotice({ ok: true, msg: `CMS block "${blockKey}" saved and live.` });
      void load();
    } else {
      setNotice({ ok: false, msg: data.error || 'Could not save CMS block.' });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Globe className="w-5 h-5 text-[#0284C7]" />
            <span>Website CMS &amp; Enquiry Management</span>
          </h2>
          <p className="text-xs text-slate-600">
            Manage public enquiries, bilingual site copy, offers, blog articles, FAQs, Google Business Profile &amp; social links, and moderated reviews.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 hover:bg-slate-50 rounded cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {notice && (
        <div className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${notice.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900'}`}>
          {notice.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{notice.msg}</span>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5 bg-slate-100 p-1 rounded-lg w-fit">
        {(
          [
            ['enquiries', `Enquiries (${enquiries.length})`, MessageSquare],
            ['blog', `Blog (${posts.length})`, FileText],
            ['faqs', `FAQs (${faqs.length})`, HelpCircle],
            ['feedback', `Feedback (${feedback.length})`, CheckCircle2],
            ['config', `Site Config & Policies (${blocks.length})`, Settings2],
          ] as const
        ).map(([k, label, Icon]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              tab === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {tab === 'enquiries' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="py-2.5 px-3 font-semibold">Ref #</th>
                <th className="py-2.5 px-3 font-semibold">Type</th>
                <th className="py-2.5 px-3 font-semibold">Contact</th>
                <th className="py-2.5 px-3 font-semibold">City / Slot</th>
                <th className="py-2.5 px-3 font-semibold">Status</th>
                <th className="py-2.5 px-3 font-semibold">Update</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {enquiries.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 px-4 text-center text-slate-500">
                    No public enquiries logged yet.
                  </td>
                </tr>
              ) : (
                enquiries.map((e) => (
                  <tr key={e.id}>
                    <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">{e.enquiryNumber}</td>
                    <td className="py-2.5 px-3 text-slate-700">{e.enquiryType}</td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-slate-900">{e.fullName}</div>
                      <div className="font-mono text-slate-500">{e.phone}</div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">
                      {e.city} {e.preferredDate ? `· ${e.preferredDate}` : ''}
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-slate-800">{e.status}</td>
                    <td className="py-2.5 px-3">
                      <select
                        value={e.status}
                        onChange={(ev) => void updateEnquiryStatus(e.id, ev.target.value)}
                        className="px-2 py-1 text-xs border border-slate-200 rounded bg-white"
                      >
                        {['NEW', 'CONTACTED', 'SCHEDULED', 'CONVERTED', 'CLOSED'].map((st) => (
                          <option key={st} value={st}>{st}</option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'blog' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleSavePost} className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-3 h-fit">
            <div className="text-sm font-bold text-slate-900">Publish New Blog Article</div>
            <input type="text" required value={postCat} onChange={(e) => setPostCat(e.target.value)} placeholder="Category" className="w-full px-3 py-2 text-xs border border-slate-200 rounded" />
            <input type="text" required value={postTitleEn} onChange={(e) => setPostTitleEn(e.target.value)} placeholder="Headline (English)" className="w-full px-3 py-2 text-xs border border-slate-200 rounded" />
            <input type="text" required value={postExcerptEn} onChange={(e) => setPostExcerptEn(e.target.value)} placeholder="Short excerpt" className="w-full px-3 py-2 text-xs border border-slate-200 rounded" />
            <textarea rows={4} required value={postBodyEn} onChange={(e) => setPostBodyEn(e.target.value)} placeholder="Full article content..." className="w-full px-3 py-2 text-xs border border-slate-200 rounded" />
            <input type="text" required value={postAuthor} onChange={(e) => setPostAuthor(e.target.value)} placeholder="Author" className="w-full px-3 py-2 text-xs border border-slate-200 rounded" />
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={postPublished} onChange={(e) => setPostPublished(e.target.checked)} />
              <span>Publish immediately on public website</span>
            </label>
            <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-[#0284C7] rounded cursor-pointer">Save Article</button>
          </form>
          <div className="lg:col-span-7 space-y-3">
            {posts.map((p) => (
              <div key={p.id} className="bg-white border border-slate-200 rounded-lg p-4 space-y-1">
                <div className="text-[11px] text-slate-500">{p.category} · {p.published ? 'Published' : 'Draft'} · {p.authorName}</div>
                <div className="text-sm font-bold text-slate-900">{p.titleEn}</div>
                <p className="text-xs text-slate-600">{p.excerptEn}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'faqs' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleSaveFaq} className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-3 h-fit">
            <div className="text-sm font-bold text-slate-900">Add Bilingual FAQ</div>
            <input type="text" required value={faqCat} onChange={(e) => setFaqCat(e.target.value)} placeholder="Category" className="w-full px-3 py-2 text-xs border border-slate-200 rounded" />
            <input type="text" required value={faqQEn} onChange={(e) => setFaqQEn(e.target.value)} placeholder="Question (English)" className="w-full px-3 py-2 text-xs border border-slate-200 rounded" />
            <textarea rows={2} required value={faqAEn} onChange={(e) => setFaqAEn(e.target.value)} placeholder="Answer (English)" className="w-full px-3 py-2 text-xs border border-slate-200 rounded" />
            <input type="text" value={faqQHi} onChange={(e) => setFaqQHi(e.target.value)} placeholder="प्रश्न (Hindi - optional)" className="w-full px-3 py-2 text-xs border border-slate-200 rounded" />
            <textarea rows={2} value={faqAHi} onChange={(e) => setFaqAHi(e.target.value)} placeholder="उत्तर (Hindi - optional)" className="w-full px-3 py-2 text-xs border border-slate-200 rounded" />
            <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-[#0284C7] rounded cursor-pointer">Save FAQ</button>
          </form>
          <div className="lg:col-span-7 space-y-2.5">
            {faqs.map((f) => (
              <div key={f.id} className="bg-white border border-slate-200 rounded-lg p-4">
                <div className="text-[11px] text-slate-500">{f.category}</div>
                <div className="text-xs font-bold text-slate-900 mt-0.5">{f.questionEn}</div>
                <div className="text-xs text-slate-600 mt-1">{f.answerEn}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'feedback' && (
        <div className="space-y-3">
          {feedback.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-6 text-xs text-slate-500 text-center">
              No patient feedback submissions yet.
            </div>
          ) : (
            feedback.map((fb) => (
              <div key={fb.id} className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs font-bold text-slate-900">
                    {fb.patientName} ({fb.city}) · {fb.rating}/5 ★ {fb.orderRef ? `· Ref ${fb.orderRef}` : ''}
                  </div>
                  <p className="text-xs text-slate-600">{fb.comment}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleModerateFeedback(fb.id, !fb.approved)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded cursor-pointer whitespace-nowrap shrink-0 ${
                    fb.approved ? 'bg-slate-200 text-slate-800' : 'bg-[#0F766E] text-white'
                  }`}
                >
                  {fb.approved ? 'Hide Review' : 'Approve & Publish'}
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'config' && (
        <form onSubmit={handleSaveBlock} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 max-w-3xl">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Content Block Key</label>
            <select value={blockKey} onChange={(e) => setBlockKey(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-200 rounded bg-white">
              <option value="contact">contact (Helpline, WhatsApp, GBP &amp; Social Links)</option>
              <option value="hero">hero (Home Headline EN/HI)</option>
              <option value="offer_banner">offer_banner (Top Announcement Banner)</option>
              <option value="policy_privacy">policy_privacy (Privacy Policy)</option>
              <option value="policy_terms">policy_terms (Terms &amp; Conditions)</option>
              <option value="policy_refund">policy_refund (Refund Policy)</option>
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input type="text" required value={blkTitleEn} onChange={(e) => setBlkTitleEn(e.target.value)} placeholder="Title (English)" className="px-3 py-2 text-xs border border-slate-200 rounded" />
            <input type="text" value={blkTitleHi} onChange={(e) => setBlkTitleHi(e.target.value)} placeholder="शीर्षक (Hindi)" className="px-3 py-2 text-xs border border-slate-200 rounded" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <textarea rows={3} value={blkBodyEn} onChange={(e) => setBlkBodyEn(e.target.value)} placeholder="Body copy (English)" className="px-3 py-2 text-xs border border-slate-200 rounded" />
            <textarea rows={3} value={blkBodyHi} onChange={(e) => setBlkBodyHi(e.target.value)} placeholder="विवरण (Hindi)" className="px-3 py-2 text-xs border border-slate-200 rounded" />
          </div>
          {blockKey === 'contact' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
              <input type="text" value={cfgPhone} onChange={(e) => setCfgPhone(e.target.value)} placeholder="Helpline Phone" className="px-3 py-2 text-xs border border-slate-200 rounded" />
              <input type="email" value={cfgEmail} onChange={(e) => setCfgEmail(e.target.value)} placeholder="Support Email" className="px-3 py-2 text-xs border border-slate-200 rounded" />
              <input type="text" value={cfgWhatsapp} onChange={(e) => setCfgWhatsapp(e.target.value)} placeholder="WhatsApp Digits (91...)" className="px-3 py-2 text-xs border border-slate-200 rounded" />
              <input type="url" value={cfgGbp} onChange={(e) => setCfgGbp(e.target.value)} placeholder="Google Business Profile URL (https://...)" className="px-3 py-2 text-xs border border-slate-200 rounded" />
              <input type="url" value={cfgLinkedin} onChange={(e) => setCfgLinkedin(e.target.value)} placeholder="LinkedIn URL (https://...)" className="px-3 py-2 text-xs border border-slate-200 rounded" />
              <input type="url" value={cfgInstagram} onChange={(e) => setCfgInstagram(e.target.value)} placeholder="Instagram URL (https://...)" className="px-3 py-2 text-xs border border-slate-200 rounded" />
            </div>
          )}
          <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded cursor-pointer">
            Save &amp; Publish Block
          </button>
        </form>
      )}
    </div>
  );
}
