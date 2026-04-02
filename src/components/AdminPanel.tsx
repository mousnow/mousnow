import { useState, useEffect, useMemo, useRef } from 'react';
import { db, auth } from '../firebase';
import { collection, onSnapshot, doc, setDoc, writeBatch, query, getDocs } from 'firebase/firestore';
import { motion, AnimatePresence } from 'motion/react';
import * as XLSX from 'xlsx';
import { 
  BarChart3, 
  Database, 
  Users, 
  Trophy, 
  Upload, 
  CheckCircle2, 
  AlertCircle, 
  Loader2, 
  Trash2,
  ChevronRight,
  PieChart as PieChartIcon,
  ShieldAlert,
  FileSpreadsheet
} from 'lucide-react';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  Cell 
} from 'recharts';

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
  // We don't want to crash the whole app, but we should log it.
  // In a real app, we might show a toast.
}

export default function AdminPanel() {
  const [activeTab, setActiveTab] = useState<'monitor' | 'import'>('monitor');
  const [votes, setVotes] = useState<any[]>([]);
  const [candidates, setCandidates] = useState<any[]>([]);
  const [dealers, setDealers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [clearing, setClearing] = useState<'dealers' | 'candidates' | 'votes' | null>(null);
  const [confirmingClear, setConfirmingClear] = useState<'dealers' | 'candidates' | 'votes' | null>(null);

  // Import Unlock States
  const [importUsername, setImportUsername] = useState('');
  const [importPassword, setImportPassword] = useState('');
  const [isImportUnlocked, setIsImportUnlocked] = useState(false);

  // Independent states for Dealer import
  const [dealerImporting, setDealerImporting] = useState(false);
  const [dealerImportStatus, setDealerImportStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [dealerImportCount, setDealerImportCount] = useState(0);

  // Independent states for Candidate import
  const [candidateImporting, setCandidateImporting] = useState(false);
  const [candidateImportStatus, setCandidateImportStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [candidateImportCount, setCandidateImportCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const GOOGLE_SHEET_URLS = {
    dealers: 'https://docs.google.com/spreadsheets/d/1Ixl-KyKngF1t1DNant1OY2ZFGahOAiJlSiSdFa-2j2w/export?format=xlsx',
    candidates: 'https://docs.google.com/spreadsheets/d/1z4jXGGYR7q1w2ul-z48NJl686QCWfeqHCYr2I4OPUaE/export?format=xlsx'
  };

  // Real-time data
  useEffect(() => {
    console.log('[Admin] AdminPanel mounted');
    
    const unsubVotes = onSnapshot(
      collection(db, 'votes'), 
      (snap) => {
        console.log(`[Admin] Received ${snap.docs.length} votes`);
        setVotes(snap.docs.map(d => ({ id: d.id, ...d.data() })));
        setLastUpdated(new Date());
      },
      (error) => handleFirestoreError(error, OperationType.GET, 'votes')
    );

    const unsubCandidates = onSnapshot(
      collection(db, 'candidates'), 
      (snap) => {
        setCandidates(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      },
      (error) => handleFirestoreError(error, OperationType.GET, 'candidates')
    );

    const unsubDealers = onSnapshot(
      collection(db, 'dealers'), 
      (snap) => {
        setDealers(snap.docs.map(d => ({ id: d.id, ...d.data() })));
        setLoading(false);
      },
      (error) => handleFirestoreError(error, OperationType.GET, 'dealers')
    );

    return () => {
      unsubVotes();
      unsubCandidates();
      unsubDealers();
    };
  }, []);

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      console.log('[Admin] Manual refresh started');
      const [votesSnap, candidatesSnap, dealersSnap] = await Promise.all([
        getDocs(collection(db, 'votes')),
        getDocs(collection(db, 'candidates')),
        getDocs(collection(db, 'dealers'))
      ]);
      
      setVotes(votesSnap.docs.map(d => ({ id: d.id, ...d.data() })));
      setCandidates(candidatesSnap.docs.map(d => ({ id: d.id, ...d.data() })));
      setDealers(dealersSnap.docs.map(d => ({ id: d.id, ...d.data() })));
      setLastUpdated(new Date());
      
      console.log(`[Admin] Manual refresh complete: ${votesSnap.size} votes, ${candidatesSnap.size} candidates, ${dealersSnap.size} dealers`);
    } catch (error) {
      console.error('[Admin] Manual refresh error:', error);
      alert('重新整理失敗，請稍後再試。');
    } finally {
      setRefreshing(false);
    }
  };

  // Calculate stats
  const stats = useMemo(() => {
    const candidateVotes: Record<string, number> = {};
    const votedDealerCodes = new Set<string>();

    votes.forEach(v => {
      // For candidate votes, we still count all votes? 
      // Or should candidate votes also be unique per dealer?
      // Usually, if a dealer can only vote once, we should only count one vote.
      // Let's assume one vote per dealer for the candidate counts too if we want "unique dealer" logic.
      if (!votedDealerCodes.has(v.dealerCode)) {
        candidateVotes[v.candidateId] = (candidateVotes[v.candidateId] || 0) + 1;
        votedDealerCodes.add(v.dealerCode);
      }
    });

    const uniqueVotedCount = votedDealerCodes.size;

    const candidateList = candidates.map(c => ({
      ...c,
      voteCount: candidateVotes[c.id] || 0
    })).sort((a, b) => b.voteCount - a.voteCount);

    // Regional winners
    const regions = Array.from(new Set(candidates.map(c => c.region)));
    const regionalWinners = regions.map(region => {
      const regionCandidates = candidateList.filter(c => c.region === region);
      const winner = regionCandidates.length > 0 ? regionCandidates[0] : null;
      return { region, winner };
    }).filter(r => r.winner);

    return { candidateList, regionalWinners, uniqueVotedCount };
  }, [votes, candidates]);

  // Voted dealers list with joined data (Unique per dealer)
  const votedDealersList = useMemo(() => {
    console.log(`[Admin] Calculating votedDealersList with ${votes.length} votes, ${dealers.length} dealers, ${candidates.length} candidates`);
    const dealerMap = new Map(dealers.map(d => [d.dealerCode, d.name]));
    const candidateMap = new Map(candidates.map(c => [c.id, c.name]));
    
    // Keep only the latest vote per dealer
    const uniqueVotesMap = new Map<string, any>();
    votes.forEach(v => {
      const existing = uniqueVotesMap.get(v.dealerCode);
      if (!existing || (v.timestamp?.seconds || 0) > (existing.timestamp?.seconds || 0)) {
        uniqueVotesMap.set(v.dealerCode, v);
      }
    });

    return Array.from(uniqueVotesMap.values()).map(v => ({
      id: v.id,
      dealerCode: v.dealerCode,
      dealerName: dealerMap.get(v.dealerCode) || '未知車商',
      voterName: v.voterName,
      candidateName: candidateMap.get(v.candidateId) || '未知候選人',
      timestamp: v.timestamp
    })).sort((a, b) => {
      const timeA = a.timestamp?.seconds || 0;
      const timeB = b.timestamp?.seconds || 0;
      return timeB - timeA;
    });
  }, [votes, dealers, candidates]);

  const performClear = async (type: 'dealers' | 'candidates' | 'votes') => {
    try {
      console.log(`[Admin] Starting clear for: ${type}`);
      const q = query(collection(db, type));
      const snapshot = await getDocs(q);
      console.log(`[Admin] Found ${snapshot.docs.length} documents to delete in ${type}`);
      
      const BATCH_LIMIT = 500;
      const docs = snapshot.docs;
      for (let i = 0; i < docs.length; i += BATCH_LIMIT) {
        const batch = writeBatch(db);
        docs.slice(i, i + BATCH_LIMIT).forEach(d => batch.delete(d.ref));
        await batch.commit();
        console.log(`[Admin] Batch committed for ${type} (${i + BATCH_LIMIT} items)`);
      }
    } catch (error) {
      console.error(`[Admin] Error clearing ${type}:`, error);
      throw error;
    }
  };

  const handleGoogleSheetImport = async (type: 'dealers' | 'candidates') => {
    if (type === 'dealers') {
      setDealerImporting(true);
      setDealerImportStatus('idle');
    } else {
      setCandidateImporting(true);
      setCandidateImportStatus('idle');
    }

    try {
      // Clear existing data first for non-cumulative import
      await performClear(type);

      const response = await fetch(GOOGLE_SHEET_URLS[type]);
      if (!response.ok) throw new Error('無法讀取 Google 表單，請確認連結權限已開啟');
      
      const arrayBuffer = await response.arrayBuffer();
      const workbook = XLSX.read(arrayBuffer, { type: 'array' });
      const sheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[sheetName];
      const json = XLSX.utils.sheet_to_json(worksheet, { header: 1 }) as any[][];
      
      if (!json || json.length === 0) {
        throw new Error('表單中沒有找到任何資料。');
      }

      const firstRowStr = JSON.stringify(json[0]);
      const hasHeader = /編號|ID|名稱|姓名|區域|Region|Name/i.test(firstRowStr);
      const rows = (hasHeader && json.length > 1) ? json.slice(1) : json;
      
      const count = await processImport(rows, type);
      
      if (type === 'dealers') {
        setDealerImportCount(count);
        setDealerImportStatus('success');
      } else {
        setCandidateImportCount(count);
        setCandidateImportStatus('success');
      }
    } catch (err: any) {
      console.error('Google Sheet Import Error:', err);
      if (type === 'dealers') setDealerImportStatus('error');
      else setCandidateImportStatus('error');
      alert(err.message || '匯入失敗');
    } finally {
      if (type === 'dealers') setDealerImporting(false);
      else setCandidateImporting(false);
    }
  };

  const processImport = async (data: any[][], type: 'dealers' | 'candidates') => {
    if (data.length === 0) throw new Error('檔案中沒有資料');

    // Find column indices based on headers
    const headers = data[0].map(h => String(h || '').trim());
    let idIdx = 0;
    let nameIdx = 1;
    let regionIdx = 2;

    const findIdx = (keywords: string[]) => {
      return headers.findIndex(h => keywords.some(k => h.includes(k)));
    };

    if (type === 'dealers') {
      const foundId = findIdx(['編號', '代碼', 'Code']);
      const foundName = findIdx(['名稱', '車商', 'Name']);
      const foundRegion = findIdx(['區域', '會長區域', 'Region']);
      if (foundId !== -1) idIdx = foundId;
      if (foundName !== -1) nameIdx = foundName;
      if (foundRegion !== -1) regionIdx = foundRegion;
    } else {
      const foundNo = findIdx(['號次', '編號', 'No']);
      const foundName = findIdx(['候選人', '姓名', '名稱', 'Name']);
      const foundRegion = findIdx(['區域', '會長區域', 'Region']);
      if (foundNo !== -1) idIdx = foundNo;
      if (foundName !== -1) nameIdx = foundName;
      if (foundRegion !== -1) regionIdx = foundRegion;
    }

    const normalizedData: { id: string, name: string, region: string, no?: string }[] = [];
    
    // Skip header row if it looks like a header
    const startRow = (headers.some(h => h.includes('名稱') || h.includes('區域') || h.includes('姓名'))) ? 1 : 0;

    data.slice(startRow).forEach((row, index) => {
      if (!row || !Array.isArray(row) || row.length === 0) return;
      const cols = row.map(c => String(c || '').trim());
      const filteredCols = cols.filter(c => c !== '');
      if (filteredCols.length === 0) return;
      
      if (cols.length >= 3 && cols[nameIdx] && cols[regionIdx]) {
        normalizedData.push({ 
          id: cols[idIdx] || `AUTO_${Date.now()}_${index}`, 
          name: cols[nameIdx], 
          region: cols[regionIdx], 
          no: cols[idIdx] 
        });
      } else if (filteredCols.length === 2) {
        // Assume Region, Name based on user's horizontal example
        normalizedData.push({ 
          id: `AUTO_${Date.now()}_${index}`, 
          name: filteredCols[1], 
          region: filteredCols[0] 
        });
      } else if (filteredCols.length % 2 === 0 && filteredCols.length >= 2) {
        for (let i = 0; i < filteredCols.length; i += 2) {
          normalizedData.push({ 
            id: `AUTO_${Date.now()}_${index}_${i}`, 
            name: filteredCols[i+1], 
            region: filteredCols[i] 
          });
        }
      }
    });
    
    if (normalizedData.length === 0) throw new Error('無法解析有效的資料');

    const BATCH_LIMIT = 500;
    let totalProcessed = 0;
    for (let i = 0; i < normalizedData.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      const chunk = normalizedData.slice(i, i + BATCH_LIMIT);
      chunk.forEach(item => {
        const ref = doc(db, type, type === 'dealers' ? item.id.toUpperCase() : item.id);
        batch.set(ref, type === 'dealers' 
          ? { dealerCode: item.id.toUpperCase(), name: item.name, region: item.region }
          : { candidateId: item.id, candidateNo: item.no || '', name: item.name, region: item.region }
        );
      });
      await batch.commit();
      totalProcessed += chunk.length;
    }
    return totalProcessed;
  };

  const handleClearData = async (type: 'dealers' | 'candidates' | 'votes') => {
    let typeName = '';
    if (type === 'dealers') typeName = '車商清單';
    else if (type === 'candidates') typeName = '候選人清單';
    else if (type === 'votes') typeName = '投票紀錄';

    setClearing(type);
    setConfirmingClear(null);

    // Reset import status when clearing
    if (type === 'dealers') {
      setDealerImportStatus('idle');
      setDealerImportCount(0);
    } else if (type === 'candidates') {
      setCandidateImportStatus('idle');
      setCandidateImportCount(0);
    }

    try {
      await performClear(type);
      console.log(`[Admin] ${typeName} cleared successfully`);
    } catch (err) {
      console.error('Clear Error:', err);
      alert('清除失敗，請檢查權限或網路連線');
    } finally {
      setClearing(null);
    }
  };

  const COLORS = ['#ef4444', '#f97316', '#f59e0b', '#10b981', '#3b82f6', '#6366f1', '#8b5cf6', '#d946ef'];

  return (
    <div className="space-y-8">
      {/* Stats Overview */}
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100">
            <div className="flex items-center gap-4">
              <div className="p-3 bg-blue-100 text-save-blue rounded-xl">
                <BarChart3 size={24} />
              </div>
              <div>
                <p className="text-slate-500 text-sm font-medium">總投票數 (不重複車商)</p>
                <h3 className="text-2xl font-bold text-slate-800">{stats.uniqueVotedCount}</h3>
              </div>
            </div>
          </div>
          <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100">
            <div className="flex items-center gap-4">
              <div className="p-3 bg-yellow-100 text-yellow-700 rounded-xl">
                <Users size={24} />
              </div>
              <div>
                <p className="text-slate-500 text-sm font-medium">候選人數</p>
                <h3 className="text-2xl font-bold text-slate-800">{candidates.length}</h3>
              </div>
            </div>
          </div>
          <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100">
            <div className="flex items-center gap-4">
              <div className="p-3 bg-slate-100 text-slate-600 rounded-xl">
                <Database size={24} />
              </div>
              <div>
                <p className="text-slate-500 text-sm font-medium">車商總數</p>
                <h3 className="text-2xl font-bold text-slate-800">{dealers.length}</h3>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Tabs Navigation */}
      <div className="flex items-center justify-between">
        <div className="flex bg-white p-1 rounded-xl shadow-sm border border-slate-100 w-fit">
          <button 
            onClick={() => setActiveTab('monitor')}
            className={`flex items-center gap-2 px-6 py-2 rounded-lg font-medium transition-all ${
              activeTab === 'monitor' ? 'bg-save-blue text-white shadow-md' : 'text-slate-500 hover:bg-slate-50'
            }`}
          >
            <PieChartIcon size={18} />
            數據監控
          </button>
          <button 
            onClick={() => setActiveTab('import')}
            className={`flex items-center gap-2 px-6 py-2 rounded-lg font-medium transition-all ${
              activeTab === 'import' ? 'bg-save-blue text-white shadow-md' : 'text-slate-500 hover:bg-slate-50'
            }`}
          >
            <Upload size={18} />
            資料匯入
          </button>
        </div>
        
        <button
          onClick={handleManualRefresh}
          disabled={refreshing}
          className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 text-slate-600 rounded-xl hover:bg-slate-50 transition-all text-sm font-bold shadow-sm disabled:opacity-50"
        >
          <Loader2 className={refreshing ? "animate-spin" : ""} size={16} />
          <div className="flex flex-col items-start leading-none">
            <span>{refreshing ? "同步中..." : "強制重新整理"}</span>
            {lastUpdated && (
              <span className="text-[9px] text-slate-400 mt-0.5 font-normal">
                最後更新: {lastUpdated.toLocaleTimeString()}
              </span>
            )}
          </div>
        </button>
      </div>

      <AnimatePresence mode="wait">
        {activeTab === 'monitor' ? (
          <motion.div 
            key="monitor"
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 20 }}
            className="space-y-8"
          >
            {/* Regional Winners */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/50 flex items-center gap-2">
                <Trophy size={20} className="text-amber-500" />
                <h3 className="font-bold text-slate-800">各區域最高得票會長</h3>
              </div>
              <div className="p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {stats.regionalWinners.map((r, idx) => (
                  <div key={idx} className="p-4 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between">
                    <div>
                      <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">{r.region}</p>
                      <p className="text-lg font-bold text-slate-800">{r.winner?.name}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-2xl font-black text-save-blue">{r.winner?.voteCount}</p>
                      <p className="text-[10px] text-slate-400 font-bold uppercase">Votes</p>
                    </div>
                  </div>
                ))}
                {stats.regionalWinners.length === 0 && (
                  <p className="col-span-full text-center py-8 text-slate-400 italic">目前尚無投票數據</p>
                )}
              </div>
            </div>

            {/* Vote Chart */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-6">
              <h3 className="font-bold text-slate-800 mb-6 flex items-center gap-2">
                <BarChart3 size={20} className="text-save-blue" />
                候選人票數統計
              </h3>
              <div className="h-[400px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={stats.candidateList} layout="vertical" margin={{ left: 40, right: 40 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                    <XAxis type="number" hide />
                    <YAxis 
                      dataKey="name" 
                      type="category" 
                      axisLine={false} 
                      tickLine={false}
                      tick={{ fill: '#64748b', fontSize: 14, fontWeight: 600 }}
                    />
                    <Tooltip 
                      cursor={{ fill: '#f8fafc' }}
                      contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                    />
                    <Bar dataKey="voteCount" radius={[0, 8, 8, 0]} barSize={32}>
                      {stats.candidateList.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={index % 2 === 0 ? '#1E60D2' : '#FFF200'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Voted Dealers Table */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Database size={20} className="text-save-blue" />
                  <h3 className="font-bold text-slate-800">已投票車商</h3>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs font-bold bg-blue-100 text-save-blue px-2 py-1 rounded-full">
                    共 {votedDealersList.length} 筆
                  </span>
                  {votedDealersList.length > 0 && (
                    <div className="flex items-center gap-2">
                      {confirmingClear === 'votes' ? (
                        <div className="flex items-center gap-2 animate-in fade-in slide-in-from-right-2">
                          <span className="text-[10px] font-bold text-red-600 uppercase">確定清空？</span>
                          <button
                            onClick={() => handleClearData('votes')}
                            disabled={clearing === 'votes'}
                            className="px-2 py-1 bg-red-600 text-white text-[10px] font-bold rounded hover:bg-red-700 transition-colors"
                          >
                            {clearing === 'votes' ? '處理中...' : '確認'}
                          </button>
                          <button
                            onClick={() => setConfirmingClear(null)}
                            className="px-2 py-1 bg-slate-200 text-slate-600 text-[10px] font-bold rounded hover:bg-slate-300 transition-colors"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => setConfirmingClear('votes')}
                          disabled={clearing === 'votes'}
                          className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition-colors disabled:opacity-50"
                          title="清空所有投票紀錄"
                        >
                          {clearing === 'votes' ? <Loader2 className="animate-spin" size={16} /> : <Trash2 size={16} />}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-100">
                    <tr>
                      <th className="px-6 py-3 font-bold text-slate-600">車商代碼</th>
                      <th className="px-6 py-3 font-bold text-slate-600">車商</th>
                      <th className="px-6 py-3 font-bold text-slate-600">填寫人</th>
                      <th className="px-6 py-3 font-bold text-slate-600">候選人</th>
                      <th className="px-6 py-3 font-bold text-slate-600 text-right">時間</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {votedDealersList.map((v) => (
                      <tr key={v.id} className="hover:bg-slate-50 transition-colors">
                        <td className="px-6 py-4 font-mono text-xs text-slate-500">{v.dealerCode}</td>
                        <td className="px-6 py-4 font-bold text-slate-800">{v.dealerName}</td>
                        <td className="px-6 py-4 text-slate-600">{v.voterName}</td>
                        <td className="px-6 py-4">
                          <span className="px-2 py-1 bg-blue-50 text-save-blue rounded-md text-xs font-bold border border-blue-100">
                            {v.candidateName}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-right text-slate-400 text-xs">
                          {v.timestamp?.toDate ? v.timestamp.toDate().toLocaleString('zh-TW') : '剛剛'}
                        </td>
                      </tr>
                    ))}
                    {votedDealersList.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-6 py-12 text-center text-slate-400 italic">
                          尚無投票紀錄
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </motion.div>
        ) : (
          <motion.div 
            key="import"
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            className="space-y-6"
          >
            {!isImportUnlocked ? (
              <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-8 max-w-md mx-auto">
                <div className="text-center mb-6">
                  <div className="inline-flex p-3 bg-blue-50 text-save-blue rounded-xl mb-4">
                    <ShieldAlert size={32} />
                  </div>
                  <h3 className="text-xl font-bold text-slate-800">匯入功能權限驗證</h3>
                  <p className="text-slate-500 text-sm mt-1">請輸入專屬帳號密碼以解鎖匯入功能</p>
                </div>
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-bold text-slate-700 mb-1">帳號</label>
                    <input 
                      type="text"
                      value={importUsername}
                      onChange={(e) => setImportUsername(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && (importUsername === 'SG0705' && importPassword === 'SG0705' ? setIsImportUnlocked(true) : alert('帳號或密碼錯誤'))}
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-save-blue focus:border-transparent outline-none transition-all"
                      placeholder="請輸入帳號"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-slate-700 mb-1">密碼</label>
                    <input 
                      type="password"
                      value={importPassword}
                      onChange={(e) => setImportPassword(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && (importUsername === 'SG0705' && importPassword === 'SG0705' ? setIsImportUnlocked(true) : alert('帳號或密碼錯誤'))}
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-save-blue focus:border-transparent outline-none transition-all"
                      placeholder="請輸入密碼"
                    />
                  </div>
                  <button 
                    onClick={() => {
                      if (importUsername === 'SG0705' && importPassword === 'SG0705') {
                        setIsImportUnlocked(true);
                      } else {
                        alert('帳號或密碼錯誤');
                      }
                    }}
                    className="w-full py-3 bg-save-blue text-white rounded-xl font-bold hover:bg-save-dark-blue transition-all"
                  >
                    解鎖匯入功能
                  </button>
                </div>
              </div>
            ) : (
              <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-8">
                <div className="mb-8">
                  <h3 className="text-xl font-bold text-slate-800">雲端資料同步</h3>
                  <p className="text-slate-500 text-sm mt-1">點擊下方按鈕自動從 Google Drive 讀取並匯入最新清單</p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Dealers Import Card */}
                  <div className="p-6 bg-slate-50 rounded-2xl border border-slate-200 space-y-4">
                    <div className="flex items-center gap-3 text-save-blue">
                      <Database size={24} />
                      <h4 className="font-bold text-lg">車商清單同步</h4>
                    </div>
                    <p className="text-sm text-slate-500">自動讀取 Google 表單中的車商編號、名稱與區域資訊。</p>
                    <div className="flex gap-2">
                      <button 
                        onClick={() => handleGoogleSheetImport('dealers')}
                        disabled={dealerImporting}
                        className="flex-1 py-3 bg-save-blue text-white rounded-xl font-bold hover:bg-save-dark-blue disabled:opacity-50 transition-all flex items-center justify-center gap-2"
                      >
                        {dealerImporting ? <Loader2 className="animate-spin" size={20} /> : <Upload size={20} />}
                        上傳車商
                      </button>
                      {confirmingClear === 'dealers' ? (
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => handleClearData('dealers')}
                            disabled={clearing === 'dealers'}
                            className="px-3 py-3 bg-red-600 text-white text-xs font-bold rounded-xl hover:bg-red-700 transition-all"
                          >
                            確認
                          </button>
                          <button
                            onClick={() => setConfirmingClear(null)}
                            className="px-3 py-3 bg-slate-200 text-slate-600 text-xs font-bold rounded-xl hover:bg-slate-300 transition-all"
                          >
                            X
                          </button>
                        </div>
                      ) : (
                        <button 
                          onClick={() => setConfirmingClear('dealers')}
                          disabled={clearing === 'dealers'}
                          className="p-3 border border-red-200 text-red-600 rounded-xl hover:bg-red-50 transition-all disabled:opacity-50"
                          title="清除所有車商"
                        >
                          {clearing === 'dealers' ? <Loader2 className="animate-spin" size={20} /> : <Trash2 size={20} />}
                        </button>
                      )}
                    </div>
                    
                    {dealerImportStatus === 'success' && (
                      <div className="p-3 bg-green-50 border border-green-100 text-green-600 rounded-xl text-xs flex items-center gap-2">
                        <CheckCircle2 size={14} />
                        同步成功！共 {dealerImportCount} 筆。
                      </div>
                    )}
                    {dealerImportStatus === 'error' && (
                      <div className="p-3 bg-red-50 border border-red-100 text-red-600 rounded-xl text-xs flex items-center gap-2">
                        <AlertCircle size={14} />
                        同步失敗，請檢查權限。
                      </div>
                    )}
                  </div>

                  {/* Candidates Import Card */}
                  <div className="p-6 bg-slate-50 rounded-2xl border border-slate-200 space-y-4">
                    <div className="flex items-center gap-3 text-save-blue">
                      <Users size={24} />
                      <h4 className="font-bold text-lg">候選人清單同步</h4>
                    </div>
                    <p className="text-sm text-slate-500">自動讀取 Google 表單中的候選人 ID、姓名與參選區域。</p>
                    <div className="flex gap-2">
                      <button 
                        onClick={() => handleGoogleSheetImport('candidates')}
                        disabled={candidateImporting}
                        className="flex-1 py-3 bg-save-blue text-white rounded-xl font-bold hover:bg-save-dark-blue disabled:opacity-50 transition-all flex items-center justify-center gap-2"
                      >
                        {candidateImporting ? <Loader2 className="animate-spin" size={20} /> : <Upload size={20} />}
                        上傳候選人
                      </button>
                      {confirmingClear === 'candidates' ? (
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => handleClearData('candidates')}
                            disabled={clearing === 'candidates'}
                            className="px-3 py-3 bg-red-600 text-white text-xs font-bold rounded-xl hover:bg-red-700 transition-all"
                          >
                            確認
                          </button>
                          <button
                            onClick={() => setConfirmingClear(null)}
                            className="px-3 py-3 bg-slate-200 text-slate-600 text-xs font-bold rounded-xl hover:bg-slate-300 transition-all"
                          >
                            X
                          </button>
                        </div>
                      ) : (
                        <button 
                          onClick={() => setConfirmingClear('candidates')}
                          disabled={clearing === 'candidates'}
                          className="p-3 border border-red-200 text-red-600 rounded-xl hover:bg-red-50 transition-all disabled:opacity-50"
                          title="清除所有候選人"
                        >
                          {clearing === 'candidates' ? <Loader2 className="animate-spin" size={20} /> : <Trash2 size={20} />}
                        </button>
                      )}
                    </div>

                    {candidateImportStatus === 'success' && (
                      <div className="p-3 bg-green-50 border border-green-100 text-green-600 rounded-xl text-xs flex items-center gap-2">
                        <CheckCircle2 size={14} />
                        同步成功！共 {candidateImportCount} 筆。
                      </div>
                    )}
                    {candidateImportStatus === 'error' && (
                      <div className="p-3 bg-red-50 border border-red-100 text-red-600 rounded-xl text-xs flex items-center gap-2">
                        <AlertCircle size={14} />
                        同步失敗，請檢查權限。
                      </div>
                    )}
                  </div>
                </div>

                {/* Data Preview Section */}
                <div className="mt-12 space-y-8">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                    {/* Dealers List */}
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <h4 className="font-bold text-slate-800 flex items-center gap-2">
                          <Database size={18} className="text-save-blue" />
                          目前車商清單 ({dealers.length})
                        </h4>
                      </div>
                      <div className="bg-slate-50 rounded-xl border border-slate-200 overflow-hidden">
                        <div className="max-h-[400px] overflow-y-auto">
                          <table className="w-full text-left text-sm">
                            <thead className="bg-slate-100 sticky top-0">
                              <tr>
                                <th className="px-4 py-2 font-bold text-slate-600">編號</th>
                                <th className="px-4 py-2 font-bold text-slate-600">名稱</th>
                                <th className="px-4 py-2 font-bold text-slate-600">區域</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200">
                              {dealers.map((d, i) => (
                                <tr key={d.id} className="hover:bg-white transition-colors">
                                  <td className="px-4 py-2 font-mono text-xs">{d.dealerCode}</td>
                                  <td className="px-4 py-2">{d.name}</td>
                                  <td className="px-4 py-2 text-slate-500">{d.region}</td>
                                </tr>
                              ))}
                              {dealers.length === 0 && (
                                <tr>
                                  <td colSpan={3} className="px-4 py-8 text-center text-slate-400 italic">尚無車商資料</td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>

                    {/* Candidates List */}
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <h4 className="font-bold text-slate-800 flex items-center gap-2">
                          <Users size={18} className="text-save-blue" />
                          目前候選人清單 ({candidates.length})
                        </h4>
                      </div>
                      <div className="bg-slate-50 rounded-xl border border-slate-200 overflow-hidden">
                        <div className="max-h-[400px] overflow-y-auto">
                          <table className="w-full text-left text-sm">
                            <thead className="bg-slate-100 sticky top-0">
                              <tr>
                                <th className="px-4 py-2 font-bold text-slate-600">區域</th>
                                <th className="px-4 py-2 font-bold text-slate-600">候選人</th>
                                <th className="px-4 py-2 font-bold text-slate-600">號次</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200">
                              {candidates.map((c, i) => (
                                <tr key={c.id} className="hover:bg-white transition-colors">
                                  <td className="px-4 py-2 text-slate-500">{c.region}</td>
                                  <td className="px-4 py-2">{c.name}</td>
                                  <td className="px-4 py-2 font-mono text-xs">{c.candidateNo || '-'}</td>
                                </tr>
                              ))}
                              {candidates.length === 0 && (
                                <tr>
                                  <td colSpan={3} className="px-4 py-8 text-center text-slate-400 italic">尚無候選人資料</td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
