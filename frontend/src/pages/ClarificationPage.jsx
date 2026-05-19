// import { useEffect, useMemo, useState } from 'react';
// import { MessageSquareMore, Search, ShieldAlert, Sparkles } from 'lucide-react';
// import { useSearchParams } from 'react-router-dom';
// import { answerClarification, createClarification, fetchClarifications, fetchPublicTenders, fetchSession } from '../api';
// import { formatDate } from '../utils';

// function ClarificationPage() {
//   const [searchParams, setSearchParams] = useSearchParams();
//   const [tenders, setTenders] = useState([]);
//   const [clarifications, setClarifications] = useState([]);
//   const [currentUser, setCurrentUser] = useState(null);
//   const [selectedTenderId, setSelectedTenderId] = useState(searchParams.get('tender_id') || '');
//   const [question, setQuestion] = useState('');
//   const [answerDrafts, setAnswerDrafts] = useState({});
//   const [message, setMessage] = useState('');
//   const [loading, setLoading] = useState(true);
//   const [saving, setSaving] = useState(false);

//   const selectedTender = useMemo(
//     () => tenders.find((tender) => String(tender.id) === String(selectedTenderId)) || null,
//     [tenders, selectedTenderId],
//   );

//   useEffect(() => {
//     async function loadPage() {
//       try {
//         const [sessionPayload, tendersPayload] = await Promise.all([
//           fetchSession().catch(() => ({ authenticated: false, user: null })),
//           fetchPublicTenders(),
//         ]);
//         setCurrentUser(sessionPayload.authenticated ? sessionPayload.user : null);
//         setTenders(tendersPayload);

//         const defaultTenderId = searchParams.get('tender_id') || tendersPayload[0]?.id || '';
//         if (defaultTenderId && !selectedTenderId) {
//           setSelectedTenderId(String(defaultTenderId));
//         }
//       } catch (error) {
//         setMessage(`Could not load clarifications: ${error.message}`);
//       } finally {
//         setLoading(false);
//       }
//     }
//     loadPage();
//     // eslint-disable-next-line react-hooks/exhaustive-deps
//   }, []);

//   useEffect(() => {
//     if (!selectedTenderId) {
//       setClarifications([]);
//       return;
//     }

//     async function loadClarifications() {
//       try {
//         const data = await fetchClarifications(selectedTenderId);
//         setClarifications(data);
//         setMessage('');
//       } catch (error) {
//         setMessage(error.message);
//       }
//     }
//     loadClarifications();
//   }, [selectedTenderId]);

//   function handleTenderChange(value) {
//     setSelectedTenderId(value);
//     if (value) {
//       setSearchParams({ tender_id: value });
//     } else {
//       setSearchParams({});
//     }
//   }

//   async function handleQuestionSubmit(event) {
//     event.preventDefault();
//     if (!selectedTenderId || !question.trim()) {
//       setMessage('Select a tender and enter a question before submitting.');
//       return;
//     }

//     setSaving(true);
//     try {
//       const created = await createClarification({
//         tender: selectedTenderId,
//         question: question.trim(),
//         is_public: true,
//       });
//       setClarifications((prev) => [created, ...prev]);
//       setQuestion('');
//       setMessage('Your clarification question was submitted.');
//     } catch (error) {
//       setMessage(`Could not submit question: ${error.message}`);
//     } finally {
//       setSaving(false);
//     }
//   }

//   async function handleAnswerSubmit(clarificationId) {
//     const answer = (answerDrafts[clarificationId] || '').trim();
//     if (!answer) {
//       setMessage('Enter an answer before saving.');
//       return;
//     }

//     setSaving(true);
//     try {
//       const updated = await answerClarification(clarificationId, answer);
//       setClarifications((prev) => prev.map((item) => (item.id === clarificationId ? updated : item)));
//       setAnswerDrafts((prev) => ({ ...prev, [clarificationId]: '' }));
//       setMessage('Clarification answer saved.');
//     } catch (error) {
//       setMessage(`Could not save answer: ${error.message}`);
//     } finally {
//       setSaving(false);
//     }
//   }

//   const answeredCount = clarifications.filter((item) => item.answer).length;
//   const unansweredCount = clarifications.length - answeredCount;

//   if (loading) {
//     return <section className="glass-panel loading-panel">Loading clarifications...</section>;
//   }

//   return (
//     <section className="clarification-shell">
//       <section className="glass-panel clarification-hero">
//         <div>
//           <p className="eyebrow">Clarification Center</p>
//           <h2>Ask and answer tender questions in one place.</h2>
//           <p className="intro-copy">
//             Suppliers can ask procurement questions against a selected tender. Admin users can answer
//             them publicly or privately based on policy.
//           </p>
//         </div>
//         <div className="clarification-metrics">
//           <article className="summary-card metric-card">
//             <p>Questions</p>
//             <strong>{clarifications.length}</strong>
//           </article>
//           <article className="summary-card metric-card">
//             <p>Answered</p>
//             <strong>{answeredCount}</strong>
//           </article>
//           <article className="summary-card metric-card">
//             <p>Open</p>
//             <strong>{unansweredCount}</strong>
//           </article>
//         </div>
//       </section>

//       {message ? <div className="message-banner">{message}</div> : null}

//       <div className="clarification-grid">
//         <section className="glass-panel form-panel">
//           <div className="section-heading">
//             <h3>Select Tender</h3>
//             <Search size={16} />
//           </div>
//           <label>
//             Tender
//             <select value={selectedTenderId} onChange={(event) => handleTenderChange(event.target.value)}>
//               <option value="">Select a tender</option>
//               {tenders.map((tender) => (
//                 <option key={tender.id} value={tender.id}>
//                   {tender.reference_number} - {tender.title}
//                 </option>
//               ))}
//             </select>
//           </label>
//           {selectedTender ? (
//             <div className="info-card clarification-context">
//               <p className="eyebrow">Selected Tender</p>
//               <strong>{selectedTender.title}</strong>
//               <p>{selectedTender.reference_number}</p>
//               <p>Closing: {formatDate(selectedTender.closing_at)}</p>
//             </div>
//           ) : null}

//           <form className="clarification-question-form" onSubmit={handleQuestionSubmit}>
//             <div className="section-heading">
//               <h3>Ask a Question</h3>
//               <Sparkles size={16} />
//             </div>
//             <label className="wide">
//               Your Question
//               <textarea
//                 rows="5"
//                 value={question}
//                 onChange={(event) => setQuestion(event.target.value)}
//                 placeholder="Enter the procurement question or clarification request here..."
//               />
//             </label>
//             <button type="submit" className="primary-button" disabled={saving || !selectedTenderId}>
//               Submit Question
//             </button>
//             {!currentUser ? (
//               <p className="helper-text">Sign in to keep your clarification linked to your supplier profile.</p>
//             ) : null}
//           </form>
//         </section>

//         <section className="glass-panel table-panel">
//           <div className="section-heading">
//             <h3>Clarification Thread</h3>
//             <MessageSquareMore size={16} />
//           </div>
//           {clarifications.length === 0 ? (
//             <div className="empty-state-card">No clarifications have been submitted for this tender yet.</div>
//           ) : (
//             <div className="clarification-thread">
//               {clarifications.map((clarification) => (
//                 <article key={clarification.id} className="clarification-card">
//                   <div className="clarification-card-head">
//                     <div>
//                       <span className="status-pill muted">{clarification.is_public ? 'Public' : 'Private'}</span>
//                       <strong>{clarification.user}</strong>
//                       <p>{formatDate(clarification.created_at)}</p>
//                     </div>
//                     {!clarification.answer ? <span className="status-pill warning">Open</span> : <span className="status-pill success">Answered</span>}
//                   </div>
//                   <p className="clarification-question">Q: {clarification.question}</p>
//                   {clarification.answer ? (
//                     <div className="clarification-answer">
//                       <p>A: {clarification.answer}</p>
//                       <small>Answered on {formatDate(clarification.answered_at)}</small>
//                     </div>
//                   ) : currentUser?.role === 'admin' ? (
//                     <div className="clarification-answer-form">
//                       <textarea
//                         rows="3"
//                         value={answerDrafts[clarification.id] || ''}
//                         onChange={(event) => setAnswerDrafts((prev) => ({ ...prev, [clarification.id]: event.target.value }))}
//                         placeholder="Write the official answer..."
//                       />
//                       <button
//                         type="button"
//                         className="outline-button compact"
//                         onClick={() => handleAnswerSubmit(clarification.id)}
//                         disabled={saving}
//                       >
//                         <ShieldAlert size={16} />
//                         Save Answer
//                       </button>
//                     </div>
//                   ) : (
//                     <p className="helper-text">Awaiting procurement response.</p>
//                   )}
//                 </article>
//               ))}
//             </div>
//           )}
//         </section>
//       </div>
//     </section>
//   );
// }

// export default ClarificationPage;



import { useEffect, useMemo, useState } from 'react';
import { 
  MessageSquareMore, 
  Search, 
  ShieldAlert, 
  Sparkles, 
  Send, 
  User, 
  MessageCircle, 
  HelpCircle 
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';

// --- INTEGRATED UTILS ---
const formatDate = (dateString) => {
  if (!dateString) return 'N/A';
  const date = new Date(dateString);
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
};

// --- INTEGRATED MOCK API LOGIC ---
const fetchSession = async () => ({
  authenticated: true,
  user: { id: 'u1', full_name: 'Demo Admin', role: 'admin' }
});

const fetchPublicTenders = async () => [
  { id: '1', title: 'Construction of Solar Farm', reference_number: 'TND-2024-001' },
  { id: '2', title: 'IT Infrastructure Upgrade', reference_number: 'TND-2024-002' },
  { id: '3', title: 'Medical Supply Chain Support', reference_number: 'TND-2024-003' }
];

const fetchClarifications = async (tenderId) => {
  console.log('Fetching clarifications for tender:', tenderId);
  await new Promise(r => setTimeout(r, 600));
  return [
    { 
      id: 'c1', 
      question: "Is there a specific brand requirement for the solar panels or just technical specs?", 
      answer: "We require panels meeting the minimum efficiency rating of 22%. Brand is open as long as international certifications are met.",
      created_at: new Date(Date.now() - 86400000).toISOString(),
      answered_at: new Date(Date.now() - 43200000).toISOString()
    },
    { 
      id: 'c2', 
      question: "Can the delivery timeline be extended by 2 weeks?", 
      answer: null,
      created_at: new Date(Date.now() - 100000).toISOString()
    }
  ];
};

const createClarification = async (tenderId, question) => {
  console.log('Creating clarification:', { tenderId, question });
  await new Promise(r => setTimeout(r, 800));
  return {
    id: Math.random().toString(36).substr(2, 9),
    question,
    answer: null,
    created_at: new Date().toISOString()
  };
};

const answerClarification = async (id, answer) => {
  console.log('Answering clarification:', { id, answer });
  await new Promise(r => setTimeout(r, 800));
  return {
    id,
    question: "Previous question text...",
    answer,
    created_at: new Date(Date.now() - 86400000).toISOString(),
    answered_at: new Date().toISOString()
  };
};

function ClarificationPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [tenders, setTenders] = useState([]);
  const [clarifications, setClarifications] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [selectedTenderId, setSelectedTenderId] = useState(searchParams.get('tender_id') || '');
  const [question, setQuestion] = useState('');
  const [answerDrafts, setAnswerDrafts] = useState({});
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const selectedTender = useMemo(
    () => tenders.find((tender) => String(tender.id) === String(selectedTenderId)) || null,
    [tenders, selectedTenderId],
  );

  useEffect(() => {
    async function loadPage() {
      try {
        const [sessionPayload, tendersPayload] = await Promise.all([
          fetchSession().catch(() => ({ authenticated: false, user: null })),
          fetchPublicTenders(),
        ]);
        setCurrentUser(sessionPayload.user);
        setTenders(tendersPayload || []);
        if (selectedTenderId) {
          const cls = await fetchClarifications(selectedTenderId);
          setClarifications(cls || []);
        }
      } catch (err) {
        setMessage(err.message);
      } finally {
        setLoading(false);
      }
    }
    loadPage();
  }, [selectedTenderId]);

  async function handleQuestionSubmit(e) {
    e.preventDefault();
    if (!question.trim()) return;
    setSaving(true);
    try {
      const result = await createClarification(selectedTenderId, question);
      setClarifications((prev) => [result, ...prev]);
      setQuestion('');
      setMessage('Question submitted successfully.');
      setTimeout(() => setMessage(''), 3000);
    } catch (err) {
      setMessage(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleAnswerSubmit(clarificationId) {
    const ans = answerDrafts[clarificationId];
    if (!ans?.trim()) return;
    setSaving(true);
    try {
      const result = await answerClarification(clarificationId, ans);
      setClarifications((prev) => prev.map((c) => (c.id === clarificationId ? { ...c, ...result } : c)));
      setAnswerDrafts((prev) => ({ ...prev, [clarificationId]: '' }));
    } catch (err) {
      setMessage(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-6xl mx-auto py-12 px-6 animate-in fade-in duration-500">
      <header className="mb-12 text-center lg:text-left flex flex-col lg:flex-row lg:items-center justify-between gap-8">
        <div>
           <h1 className="text-4xl lg:text-5xl font-black text-slate-900 tracking-tight mb-2">Help Center</h1>
           <p className="text-xl text-slate-500 font-medium">Ask questions and view public responses for open tenders.</p>
        </div>
        <div className="flex flex-col gap-2 w-full lg:w-96">
          <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Select an Active Tender</label>
          <div className="relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
            <select 
              className="w-full pl-12 pr-4 py-4 bg-white border border-slate-200 rounded-2xl shadow-sm focus:ring-2 focus:ring-red-600/10 focus:border-red-600 outline-none transition-all font-bold appearance-none cursor-pointer"
              value={selectedTenderId} 
              onChange={(e) => {
                setSelectedTenderId(e.target.value);
                setSearchParams({ tender_id: e.target.value });
              }}
            >
              <option value="">— Select Subject Tender —</option>
              {tenders.map((t) => (
                <option key={t.id} value={t.id}>{t.title} ({t.reference_number})</option>
              ))}
            </select>
          </div>
        </div>
      </header>

      {message && (
        <div className={`mb-10 p-4 rounded-2xl font-bold text-sm flex items-center gap-3 border ${message.includes('success') ? 'bg-emerald-50 border-emerald-100 text-emerald-700' : 'bg-rose-50 border-rose-100 text-rose-700'}`}>
          <ShieldAlert size={18} />
          {message}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-10">
        <aside className="lg:col-span-1 space-y-6">
          <div className="bg-red-600 rounded-[2.5rem] p-10 text-white shadow-2xl shadow-red-600/20 relative overflow-hidden">
             <HelpCircle className="absolute -right-6 -bottom-6 opacity-10" size={160} />
             <h2 className="text-2xl font-black mb-4 relative z-10">New Inquiry?</h2>
             <p className="text-red-100 text-sm leading-relaxed mb-8 relative z-10">
               Suppliers can ask questions regarding technical specs or process requirements. Responses are made public for transparency.
             </p>
             
             <form onSubmit={handleQuestionSubmit} className="space-y-4 relative z-10">
               <textarea 
                 rows="5"
                 disabled={!selectedTenderId}
                 className="w-full p-6 bg-white/10 border border-white/20 rounded-3xl text-white placeholder:text-red-200 focus:bg-white/20 outline-none transition-all text-sm font-medium resize-none"
                 placeholder={selectedTenderId ? "Type your question here..." : "Select a tender first"}
                 value={question}
                 onChange={(e) => setQuestion(e.target.value)}
               />
               <button 
                type="submit"
                disabled={saving || !selectedTenderId || !question.trim()}
                className="w-full py-4 bg-white text-red-600 rounded-2xl font-black shadow-xl hover:scale-[1.02] active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:scale-100"
               >
                 <Send size={18} />
                 {saving ? 'Sending...' : 'Send Inquiry'}
               </button>
             </form>
          </div>

          <div className="bg-slate-50 rounded-3xl p-8 border border-slate-100">
             <h4 className="font-bold text-slate-900 mb-2 flex items-center gap-2">
               <Sparkles className="text-red-600" size={16} />
               Public Transparency
             </h4>
             <p className="text-xs text-slate-500 leading-relaxed">
               All answered questions are visible to all potential bidders to ensure a fair and level playing field.
             </p>
          </div>
        </aside>

        <section className="lg:col-span-2 space-y-6">
          {!selectedTenderId ? (
            <div className="bg-white border-2 border-dashed border-slate-100 rounded-[3rem] p-24 text-center">
               <MessageSquareMore className="mx-auto text-slate-200 mb-6" size={80} />
               <h3 className="text-2xl font-bold text-slate-400">Select a tender to view threads</h3>
               <p className="text-slate-300 mt-2">Historical inquiries will be displayed here.</p>
            </div>
          ) : (
            <div className="space-y-6">
               <h3 className="text-xl font-bold text-slate-900 flex items-center gap-3">
                 <MessageCircle className="text-red-600" size={24} />
                 Clarification Threads ({clarifications.length})
               </h3>
               
               <div className="space-y-4">
                 {clarifications.map((cl) => (
                   <article key={cl.id} className="bg-white border border-slate-100 rounded-[2rem] shadow-sm overflow-hidden hover:shadow-md transition-shadow">
                     <div className="p-8">
                       <div className="flex items-center gap-4 mb-4">
                         <div className="w-10 h-10 bg-slate-100 rounded-xl flex items-center justify-center text-slate-400">
                           <User size={20} />
                         </div>
                         <div>
                            <p className="font-bold text-slate-900 text-sm">Supplier Question</p>
                            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">{formatDate(cl.created_at)}</p>
                         </div>
                       </div>
                       <p className="text-slate-700 font-medium text-base mb-8 leading-relaxed">
                         "{cl.question}"
                       </p>

                       {cl.answer ? (
                         <div className="bg-red-50 border border-red-100 rounded-2xl p-6">
                            <div className="flex items-center gap-2 mb-3">
                               <ShieldAlert className="text-red-600" size={16} />
                               <span className="text-xs font-black text-red-600 uppercase tracking-widest">Tender Response</span>
                            </div>
                            <p className="text-red-900 font-bold text-sm leading-relaxed mb-2">{cl.answer}</p>
                            <p className="text-[10px] text-red-500/60 font-bold uppercase">Official Answered on {formatDate(cl.answered_at)}</p>
                         </div>
                       ) : ['admin', 'source_leader', 'procurement_officer'].includes(currentUser?.role) ? (
                         <div className="bg-slate-50 border border-slate-100 rounded-2xl p-6">
                           <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4">Draft Your Answer</p>
                           <textarea 
                             className="w-full p-4 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-red-600 transition-all resize-none mb-4"
                             rows="3"
                             placeholder="Write the official response..."
                             value={answerDrafts[cl.id] || ''}
                             onChange={(e) => setAnswerDrafts(prev => ({ ...prev, [cl.id]: e.target.value }))}
                           />
                           <button 
                             onClick={() => handleAnswerSubmit(cl.id)}
                             disabled={saving || !answerDrafts[cl.id]?.trim()}
                             className="px-6 py-2 bg-slate-900 hover:bg-black text-white text-xs font-bold rounded-lg transition-all disabled:opacity-50"
                           >
                             Post Public Answer
                           </button>
                         </div>
                       ) : (
                         <div className="bg-slate-50 rounded-2xl p-6 flex items-center justify-center gap-3">
                            <div className="w-2 h-2 bg-yellow-400 rounded-full animate-pulse" />
                            <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">Awaiting tender officer review</span>
                         </div>
                       )}
                     </div>
                   </article>
                 ))}

                 {clarifications.length === 0 && !loading && (
                    <div className="p-12 bg-white border border-dashed border-slate-200 rounded-[2rem] text-center">
                       <p className="text-slate-400 font-medium">No inquiries have been made yet for this tender.</p>
                    </div>
                 )}
               </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default ClarificationPage;
