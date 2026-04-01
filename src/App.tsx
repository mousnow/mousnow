import React, { useState, useEffect } from 'react';
import { auth } from './firebase';
import { signInWithPopup, GoogleAuthProvider, onAuthStateChanged, signOut } from 'firebase/auth';
import VotingForm from './components/VotingForm';
import AdminPanel from './components/AdminPanel';
import ErrorBoundary from './components/ErrorBoundary';
import { motion, AnimatePresence } from 'motion/react';
import { Settings, LogOut, LogIn } from 'lucide-react';

export default function App() {
  const [isAdmin, setIsAdmin] = useState(false);
  const [showAdminLogin, setShowAdminLogin] = useState(false);
  const [user, setUser] = useState<any>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
    });
    return () => unsub();
  }, []);

  const handleAdminLogin = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const username = formData.get('username') as string;
    const pass = formData.get('password') as string;
    
    if (username === 'SJ136' && pass === 'SJ136') {
      setIsAdmin(true);
      setShowAdminLogin(false);
    } else {
      alert('帳號或密碼錯誤');
    }
  };

  const handleGoogleLogin = async () => {
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    } catch (err) {
      console.error(err);
      alert('Google 登入失敗');
    }
  };

  const handleLogout = async () => {
    await signOut(auth);
    setIsAdmin(false);
  };

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
        <header className="bg-save-blue border-b border-save-dark-blue px-4 py-3 flex justify-between items-center sticky top-0 z-50 shadow-md h-16">
          <div className="flex items-center gap-3">
            {isAdmin && (
              <button 
                onClick={() => setIsAdmin(false)}
                className="flex items-center gap-2 px-4 py-2 text-sm font-bold text-save-blue bg-save-yellow rounded-lg hover:bg-yellow-400 transition-all shadow-sm"
              >
                <LogIn size={18} className="rotate-180" />
                回首頁
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            {isAdmin ? (
              <div className="flex items-center gap-2">
                {!user && (
                  <button 
                    onClick={handleGoogleLogin}
                    className="flex items-center gap-2 px-3 py-1.5 text-xs font-bold bg-save-yellow text-save-blue border border-save-yellow rounded-lg hover:bg-yellow-400 transition-all shadow-sm"
                  >
                    <LogIn size={14} />
                    Google 授權
                  </button>
                )}
                <button 
                  onClick={handleLogout}
                  className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white hover:bg-white/10 rounded-lg transition-colors border border-white/20"
                >
                  <LogOut size={18} />
                  登出後台
                </button>
              </div>
            ) : (
              <button 
                onClick={() => setShowAdminLogin(true)}
                className="p-2 hover:bg-white/10 rounded-full transition-colors text-white/80"
                title="管理後台"
              >
                <Settings size={20} />
              </button>
            )}
          </div>
        </header>

        <main className="max-w-4xl mx-auto p-4 md:p-8">
          <AnimatePresence mode="wait">
            {isAdmin ? (
              <motion.div
                key="admin"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
              >
                <AdminPanel />
              </motion.div>
            ) : (
              <motion.div
                key="voting"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
              >
                <VotingForm />
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        <footer className="py-12 text-center text-slate-400 text-sm border-t border-slate-100 mt-12 bg-white">
          <p>&copy; 2026 行將企業股份有限公司 版權所有</p>
          <p className="mt-1 text-save-blue font-bold">SAVE 大聯盟 - 您最值得信賴的中古車加盟體系</p>
        </footer>

        {/* Admin Login Modal */}
        <AnimatePresence>
          {showAdminLogin && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-save-blue/40 backdrop-blur-sm">
              <motion.div 
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="bg-white rounded-2xl shadow-2xl p-8 w-full max-w-md border border-slate-200"
              >
                <div className="flex justify-center mb-6">
                  <div className="bg-save-yellow px-6 py-2 rounded-lg font-black text-save-blue text-3xl italic shadow-sm">
                    SAVE
                  </div>
                </div>
                <h2 className="text-2xl font-bold mb-6 text-center text-slate-800">管理員登入</h2>
                <form onSubmit={handleAdminLogin}>
                  <div className="space-y-4">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">帳號</label>
                      <input 
                        name="username"
                        type="text" 
                        required
                        className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-save-blue focus:border-save-blue outline-none transition-all"
                        placeholder="請輸入帳號"
                        autoComplete="username"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">密碼</label>
                      <input 
                        name="password"
                        type="password" 
                        required
                        className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-save-blue focus:border-save-blue outline-none transition-all"
                        placeholder="請輸入密碼"
                        autoComplete="current-password"
                      />
                    </div>
                    <div className="flex gap-3 pt-4">
                      <button 
                        type="button"
                        onClick={() => setShowAdminLogin(false)}
                        className="flex-1 px-4 py-2 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
                      >
                        取消
                      </button>
                      <button 
                        type="submit"
                        className="flex-1 px-4 py-2 bg-save-blue text-white rounded-lg hover:bg-save-dark-blue transition-colors font-medium shadow-lg shadow-blue-200"
                      >
                        登入
                      </button>
                    </div>
                  </div>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    </ErrorBoundary>
  );
}
