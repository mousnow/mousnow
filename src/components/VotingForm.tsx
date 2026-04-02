import React, { useState, useEffect } from 'react';
import { db } from '../firebase';
import { collection, query, where, getDocs, addDoc, doc, getDoc, Timestamp, onSnapshot, setDoc } from 'firebase/firestore';
import { auth } from '../firebase';
import { motion, AnimatePresence } from 'motion/react';
import { CheckCircle2, AlertCircle, Loader2, User, Building2, Send } from 'lucide-react';

const DEADLINE = new Date('2026-04-16T23:59:59').getTime();

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export default function VotingForm() {
  const [dealerCode, setDealerCode] = useState('');
  const [dealer, setDealer] = useState<{ name: string; region: string } | null>(null);
  const [voterName, setVoterName] = useState('');
  const [candidates, setCandidates] = useState<{ id: string; name: string; candidateNo?: string }[]>([]);
  const [selectedCandidate, setSelectedCandidate] = useState('');
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const [showConfirm, setShowConfirm] = useState(false);

  const isExpired = Date.now() > DEADLINE;

  // Auto-lookup dealer
  useEffect(() => {
    if (dealerCode.length >= 3) {
      const fetchDealer = async () => {
        const docRef = doc(db, 'dealers', dealerCode.toUpperCase());
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          const data = docSnap.data() as { name: string; region: string };
          setDealer(data);
          fetchCandidates(data.region);
        } else {
          setDealer(null);
          setCandidates([]);
        }
      };
      fetchDealer();
    } else {
      setDealer(null);
      setCandidates([]);
    }
  }, [dealerCode]);

  const fetchCandidates = async (region: string) => {
    console.log(`Fetching candidates for region: "${region}"`);
    const q = query(collection(db, 'candidates'), where('region', '==', region));
    const querySnapshot = await getDocs(q);
    const list = querySnapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    })) as { id: string; name: string; candidateNo?: string }[];
    
    console.log(`Found ${list.length} candidates for region: "${region}"`);
    
    // Sort by candidateNo (numeric if possible)
    list.sort((a, b) => {
      const noA = parseInt(a.candidateNo || '999');
      const noB = parseInt(b.candidateNo || '999');
      return noA - noB;
    });
    
    setCandidates(list);
  };

  const handleCandidateClick = (id: string) => {
    if (isExpired || loading) return;
    setSelectedCandidate(id);
    setShowConfirm(true);
  };

  const confirmVote = async () => {
    if (!dealer || !selectedCandidate || !voterName) return;
    
    setShowConfirm(false);
    setLoading(true);
    try {
      console.log(`[Voting] Submitting vote for dealer: ${dealerCode}, candidate: ${selectedCandidate}`);
      const voteId = dealerCode.toUpperCase();
      await setDoc(doc(db, 'votes', voteId), {
        dealerCode: voteId,
        candidateId: selectedCandidate,
        voterName,
        timestamp: Timestamp.now(),
        region: dealer.region
      });
      console.log(`[Voting] Vote submitted successfully with ID: ${voteId}`);
      setStatus('success');
    } catch (err) {
      console.error('[Voting] Submission Error:', err);
      try {
        handleFirestoreError(err, OperationType.CREATE, 'votes');
      } catch (firestoreErr) {
        // The error is already logged in handleFirestoreError
      }
      setErrorMessage('提交失敗，請稍後再試。錯誤原因：' + (err instanceof Error ? err.message : '未知錯誤'));
      setStatus('error');
    } finally {
      setLoading(false);
    }
  };

  if (status === 'success') {
    return (
      <motion.div 
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="bg-white rounded-3xl shadow-xl p-12 text-center border border-slate-100"
      >
        <div className="w-20 h-20 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto mb-6">
          <CheckCircle2 size={48} />
        </div>
        <h2 className="text-3xl font-bold text-slate-800 mb-4">投票成功！</h2>
        <p className="text-slate-600 text-lg mb-8">
          感謝您的參與。祝您的車商業績長紅，財源廣進！
        </p>
        <button 
          onClick={() => {
            setStatus('idle');
            setDealerCode('');
            setVoterName('');
            setSelectedCandidate('');
          }}
          className="px-8 py-3 bg-slate-800 text-white rounded-xl hover:bg-slate-900 transition-all font-medium"
        >
          返回首頁
        </button>
      </motion.div>
    );
  }

  return (
    <div className="space-y-8 relative">
      {/* Confirmation Modal */}
      <AnimatePresence>
        {showConfirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white rounded-3xl shadow-2xl p-8 max-w-md w-full border border-slate-100"
            >
              <h3 className="text-2xl font-bold text-slate-800 mb-4">確認投票</h3>
              <div className="space-y-3 mb-8 text-slate-600">
                <p>您確定要將票投給：</p>
                <div className="p-4 bg-blue-50 rounded-xl border border-blue-100">
                  <p className="text-save-blue font-black text-xl">
                    {candidates.find(c => c.id === selectedCandidate)?.candidateNo && `${candidates.find(c => c.id === selectedCandidate)?.candidateNo}. `}
                    {candidates.find(c => c.id === selectedCandidate)?.name}
                  </p>
                  <p className="text-sm text-slate-500 mt-1">區域：{dealer?.region}</p>
                </div>
                <p className="text-sm italic">※ 投票後將無法修改，請再次確認。</p>
              </div>
              <div className="flex gap-3">
                <button 
                  onClick={() => setShowConfirm(false)}
                  className="flex-1 py-3 border border-slate-200 text-slate-600 rounded-xl font-bold hover:bg-slate-50 transition-all"
                >
                  取消
                </button>
                <button 
                  onClick={confirmVote}
                  className="flex-1 py-3 bg-save-blue text-white rounded-xl font-bold hover:bg-save-dark-blue transition-all shadow-lg shadow-blue-100"
                >
                  確認提交
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Logo Section */}
      <div className="flex flex-col items-center justify-center py-12">
        <div className="relative group">
          <div className="absolute -inset-1 bg-gradient-to-r from-save-yellow to-yellow-400 rounded-3xl blur opacity-25 group-hover:opacity-50 transition duration-1000 group-hover:duration-200"></div>
          <img 
            src="https://ais-pre-j3gjcfxhvuimhlted46vai-357897116090.asia-northeast1.run.app/save_logo.png" 
            alt="SAVE Logo" 
            className="relative w-64 h-auto shadow-2xl rounded-3xl border-4 border-white"
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
              const fallback = e.currentTarget.parentElement?.querySelector('.fallback-logo');
              if (fallback) fallback.classList.remove('hidden');
            }}
          />
          <div className="fallback-logo hidden relative bg-save-yellow px-12 py-6 rounded-2xl font-black text-save-blue text-6xl italic shadow-2xl border-b-8 border-save-dark-blue">
            SAVE
          </div>
        </div>
        <div className="mt-8 text-center">
          <h1 className="text-3xl font-black text-save-blue tracking-tighter sm:text-4xl">
            車商會長投票系統
          </h1>
          <p className="text-slate-500 font-medium mt-2 text-lg tracking-widest flex items-center justify-center gap-2">
            <span className="w-8 h-px bg-slate-200"></span>
            行將企業股份有限公司
            <span className="w-8 h-px bg-slate-200"></span>
          </p>
        </div>
      </div>

      <div className="bg-white rounded-3xl shadow-xl overflow-hidden border border-slate-100">
        <div className="bg-save-blue px-8 py-6 text-white border-b-4 border-save-yellow">
          <h2 className="text-2xl font-bold">會長選舉投票</h2>
          <p className="text-blue-100 text-sm mt-1">
            截止時間：2026/04/16 23:59
          </p>
        </div>

        <div className="p-8 space-y-6">
          {isExpired && (
            <div className="bg-amber-50 border border-amber-200 text-amber-700 px-4 py-3 rounded-xl flex items-center gap-3">
              <AlertCircle size={20} />
              <span className="font-medium">投票已截止，感謝您的關注。</span>
            </div>
          )}

          <div className="space-y-4">
            {/* Dealer Code */}
            <div>
              <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 mb-2">
                <Building2 size={16} className="text-save-blue" />
                車商編號
              </label>
              <input 
                type="text"
                value={dealerCode}
                onChange={(e) => setDealerCode(e.target.value)}
                placeholder="請輸入車商編號 (如: A001)"
                disabled={isExpired || loading}
                className="w-full px-5 py-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-save-blue focus:border-save-blue outline-none transition-all bg-slate-50 disabled:opacity-50 uppercase"
              />
              <AnimatePresence>
                {dealer && (
                  <motion.div 
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    className="mt-3 space-y-1"
                  >
                    <p className="text-save-blue font-bold flex items-center gap-1">
                      <CheckCircle2 size={14} />
                      車商名稱：{dealer.name}
                    </p>
                    <p className="text-save-blue font-bold flex items-center gap-1 pl-5">
                      會長區域：{dealer.region}
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Voter Name */}
            <div>
              <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 mb-2">
                <User size={16} className="text-save-blue" />
                填單人姓名
              </label>
              <input 
                type="text"
                value={voterName}
                onChange={(e) => setVoterName(e.target.value)}
                placeholder="請輸入您的姓名"
                disabled={isExpired || loading}
                className="w-full px-5 py-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-save-blue focus:border-save-blue outline-none transition-all bg-slate-50 disabled:opacity-50"
              />
            </div>

            {/* Candidate Selection */}
            <AnimatePresence>
              {dealer && voterName.trim() !== '' && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="pt-4 border-t border-slate-100"
                >
                  <label className="block text-sm font-semibold text-slate-700 mb-3">
                    請點擊下方候選人進行投票
                  </label>
                  {candidates.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {candidates.map((c) => (
                        <button 
                          key={c.id}
                          onClick={() => handleCandidateClick(c.id)}
                          disabled={loading}
                          className={cn(
                            "relative flex items-center p-4 border-2 rounded-xl cursor-pointer transition-all hover:bg-blue-50 group",
                            selectedCandidate === c.id 
                              ? "border-save-blue bg-blue-50 ring-1 ring-save-blue" 
                              : "border-slate-100"
                          )}
                        >
                          <div className="flex items-center justify-between w-full">
                            <span className={cn(
                              "font-bold text-lg transition-colors",
                              selectedCandidate === c.id ? "text-save-blue" : "text-slate-700 group-hover:text-save-blue"
                            )}>
                              {c.candidateNo ? `${c.candidateNo}. ` : ''}{c.name}
                            </span>
                            <div className={cn(
                              "w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all",
                              selectedCandidate === c.id 
                                ? "border-save-blue bg-save-blue text-white" 
                                : "border-slate-200 group-hover:border-save-blue"
                            )}>
                              {selectedCandidate === c.id && <CheckCircle2 size={16} />}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-slate-400 italic py-4 text-center">該區域目前無候選人</p>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {status === 'error' && (
            <div className="p-4 bg-red-50 border border-red-100 text-red-600 rounded-xl text-sm flex items-center gap-2">
              <AlertCircle size={18} />
              {errorMessage}
            </div>
          )}

          {loading && (
            <div className="flex items-center justify-center py-4">
              <Loader2 className="animate-spin text-save-blue" size={32} />
              <span className="ml-2 text-slate-600 font-medium">處理中...</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Helper for conditional classes
function cn(...classes: any[]) {
  return classes.filter(Boolean).join(' ');
}
