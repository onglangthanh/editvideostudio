import React, { useEffect, useState } from 'react';
import {
  KeyRound,
  LogOut,
  Plus,
  ShieldCheck,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  StudioAccountPublic,
  StudioSessionInfo,
  changeOwnPassword,
  loginWithAccount,
  logoutStudioSession,
  registerMemberAccount,
  repoAdminDeleteAccount,
  repoAdminUpsertAccount,
  repoListAccountsForAdmin,
} from '../template-studio/templateRepository';
import { StudioRole } from '../types/template';

interface AuthLoginModalProps {
  isOpen: boolean;
  session: StudioSessionInfo;
  onClose: () => void;
  onOpenAdminWorkspace?: () => void;
  onLoginSuccess?: (session: StudioSessionInfo) => void;
}

type AuthTab = 'signin' | 'register';
type AccountViewTab = 'profile' | 'password' | 'manage_users';

export const AuthLoginModal: React.FC<AuthLoginModalProps> = ({
  isOpen,
  session,
  onClose,
  onOpenAdminWorkspace,
  onLoginSuccess,
}) => {
  const [authTab, setAuthTab] = useState<AuthTab>('signin');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [accountViewTab, setAccountViewTab] = useState<AccountViewTab>('profile');
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');

  // Admin account manager states
  const [accounts, setAccounts] = useState<StudioAccountPublic[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [newAccUser, setNewAccUser] = useState('');
  const [newAccName, setNewAccName] = useState('');
  const [newAccRole, setNewAccRole] = useState<StudioRole>('editor');
  const [newAccPass, setNewAccPass] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setAccountViewTab('profile');
  }, [isOpen]);

  const loadAdminAccounts = async () => {
    if (!session.isAdmin) return;
    setLoadingAccounts(true);
    try {
      const list = await repoListAccountsForAdmin();
      setAccounts(list);
    } catch {
      setAccounts([]);
    } finally {
      setLoadingAccounts(false);
    }
  };

  useEffect(() => {
    if (isOpen && session.isAdmin && accountViewTab === 'manage_users') {
      void loadAdminAccounts();
    }
  }, [isOpen, session.isAdmin, accountViewTab]);

  if (!isOpen) return null;

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const res = await loginWithAccount(username, password);
      if (!res.ok) {
        setErrorMsg(res.message || 'Đăng nhập thất bại.');
        return;
      }
      setPassword('');
      onClose();
      if (res.session) {
        onLoginSuccess?.(res.session);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const res = await registerMemberAccount(username, displayName, password);
      if (!res.ok) {
        setErrorMsg(res.message || 'Không thể tạo tài khoản.');
        return;
      }
      setPassword('');
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    setBusy(true);
    try {
      await logoutStudioSession();
      setErrorMsg(null);
      setSuccessMsg(null);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const res = await changeOwnPassword(curPass, newPass);
    if (!res.ok) {
      setErrorMsg(res.message || 'Không thể đổi mật khẩu.');
      return;
    }
    setCurPass('');
    setNewPass('');
    setSuccessMsg('Đã cập nhật mật khẩu thành công.');
  };

  const handleAdminCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const res = await repoAdminUpsertAccount({
      username: newAccUser,
      displayName: newAccName,
      role: newAccRole,
      password: newAccPass,
    });
    if (!res.ok) {
      setErrorMsg(res.message || 'Không thể tạo tài khoản.');
      return;
    }
    setNewAccUser('');
    setNewAccName('');
    setNewAccPass('');
    setNewAccRole('editor');
    setSuccessMsg('Đã thêm tài khoản mới.');
    await loadAdminAccounts();
  };

  const handleToggleAccountRole = async (acc: StudioAccountPublic) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const nextRole: StudioRole = acc.role === 'admin' ? 'editor' : 'admin';
    const res = await repoAdminUpsertAccount({
      id: acc.id,
      username: acc.username,
      displayName: acc.displayName,
      role: nextRole,
    });
    if (!res.ok) {
      setErrorMsg(res.message || 'Không thể thay đổi quyền tài khoản.');
      return;
    }
    await loadAdminAccounts();
  };

  const handleDeleteAccount = async (accountId: string) => {
    setErrorMsg(null);
    const res = await repoAdminDeleteAccount(accountId);
    if (!res.ok) {
      setErrorMsg(res.message || 'Không thể xóa tài khoản.');
      return;
    }
    await loadAdminAccounts();
  };

  return (
    <div
      className="font-apple fixed inset-0 z-[90] flex items-center justify-center bg-black/70 backdrop-blur-md p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md rounded-[26px] bg-[#1C1C1E]/95 border border-white/[0.12] shadow-[0_24px_64px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.12)] overflow-hidden">
        {/* Header */}
        <div className="px-6 pt-5 pb-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <h2
            id="auth-modal-title"
            className="text-[17px] font-semibold tracking-[-0.02em] text-[#F5F5F7]"
          >
            {session.isAuthenticated ? 'Tài khoản' : 'Đăng nhập'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-8 h-8 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-[#9CA3AF] hover:text-[#F5F5F7] flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.8} />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[80dvh] overflow-y-auto">
          {errorMsg && (
            <div className="p-3 rounded-2xl bg-red-500/15 border border-red-500/30 text-xs text-red-200">
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div className="p-3 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-200">
              {successMsg}
            </div>
          )}

          {!session.isAuthenticated ? (
            <>
              {/* Segmented Control: Sign In vs Member Sign Up */}
              <div className="grid grid-cols-2 p-1 rounded-full bg-white/[0.06] border border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('signin');
                    setErrorMsg(null);
                  }}
                  className={`min-h-[34px] rounded-full text-[13px] font-medium transition-all cursor-pointer ${
                    authTab === 'signin'
                      ? 'bg-white/[0.16] text-[#F5F5F7] shadow-sm'
                      : 'text-[#8E8E93] hover:text-[#F5F5F7]'
                  }`}
                >
                  Đăng nhập
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('register');
                    setErrorMsg(null);
                  }}
                  className={`min-h-[34px] rounded-full text-[13px] font-medium transition-all cursor-pointer ${
                    authTab === 'register'
                      ? 'bg-white/[0.16] text-[#F5F5F7] shadow-sm'
                      : 'text-[#8E8E93] hover:text-[#F5F5F7]'
                  }`}
                >
                  Đăng ký thành viên
                </button>
              </div>

              {authTab === 'signin' ? (
                <form onSubmit={handleSignIn} className="space-y-4">
                  <div className="space-y-3">
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-[#AEAEB2]">
                        Tài khoản
                      </span>
                      <input
                        type="text"
                        autoFocus
                        autoComplete="username"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="Nhập tên đăng nhập..."
                        className="w-full min-h-[42px] px-4 rounded-2xl bg-black/40 border border-white/[0.1] text-[14px] text-[#F5F5F7] placeholder:text-[#636366] focus:outline-none focus:border-white/30"
                      />
                    </label>

                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-[#AEAEB2]">
                        Mật khẩu
                      </span>
                      <input
                        type="password"
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Nhập mật khẩu..."
                        className="w-full min-h-[42px] px-4 rounded-2xl bg-black/40 border border-white/[0.1] text-[14px] text-[#F5F5F7] placeholder:text-[#636366] focus:outline-none focus:border-white/30"
                      />
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[44px] rounded-full bg-[#F5F5F7] hover:bg-white disabled:opacity-50 text-[14px] font-semibold text-[#0B0C0E] transition-colors cursor-pointer"
                  >
                    {busy ? 'Đang xác thực...' : 'Đăng nhập'}
                  </button>

                  <div className="pt-1 text-center text-[11.5px] text-[#8E8E93] space-y-0.5">
                    <div>Phân quyền tự động theo tài khoản</div>
                    <div className="font-mono-tabular text-[#AEAEB2]">
                      Thành viên: thanhvien / 123456 · Admin: admin / 2026
                    </div>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleRegister} className="space-y-4">
                  <div className="space-y-3">
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-[#AEAEB2]">
                        Tên hiển thị
                      </span>
                      <input
                        type="text"
                        autoFocus
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Ví dụ: Nguyễn Văn A"
                        className="w-full min-h-[42px] px-4 rounded-2xl bg-black/40 border border-white/[0.1] text-[14px] text-[#F5F5F7] placeholder:text-[#636366] focus:outline-none focus:border-white/30"
                      />
                    </label>

                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-[#AEAEB2]">
                        Tên đăng nhập
                      </span>
                      <input
                        type="text"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="Chỉ chữ thường, số (VD: minhanh)"
                        className="w-full min-h-[42px] px-4 rounded-2xl bg-black/40 border border-white/[0.1] text-[14px] text-[#F5F5F7] placeholder:text-[#636366] focus:outline-none focus:border-white/30"
                      />
                    </label>

                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-[#AEAEB2]">
                        Mật khẩu
                      </span>
                      <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Tối thiểu 4 ký tự"
                        className="w-full min-h-[42px] px-4 rounded-2xl bg-black/40 border border-white/[0.1] text-[14px] text-[#F5F5F7] placeholder:text-[#636366] focus:outline-none focus:border-white/30"
                      />
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[44px] rounded-full bg-[#F5F5F7] hover:bg-white disabled:opacity-50 text-[14px] font-semibold text-[#0B0C0E] transition-colors cursor-pointer"
                  >
                    {busy ? 'Đang tạo...' : 'Tạo tài khoản thành viên'}
                  </button>
                </form>
              )}
            </>
          ) : (
            /* Authenticated Account View */
            <div className="space-y-5">
              {/* Account Summary */}
              <div className="rounded-2xl bg-white/[0.04] border border-white/[0.08] p-4 flex items-center justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="text-[15px] font-semibold text-[#F5F5F7] truncate">
                    {session.operatorName}
                  </div>
                  <div className="text-xs text-[#8E8E93] font-mono-tabular truncate">
                    @{session.username} ·{' '}
                    <span className={session.isAdmin ? 'text-[#E4B872]' : 'text-[#AEAEB2]'}>
                      {session.isAdmin ? 'Quản trị viên (Admin)' : 'Thành viên'}
                    </span>
                  </div>
                </div>
                {session.isAdmin ? (
                  <ShieldCheck className="w-5 h-5 text-[#E4B872] shrink-0" strokeWidth={1.75} />
                ) : (
                  <UserCheck className="w-5 h-5 text-[#AEAEB2] shrink-0" strokeWidth={1.75} />
                )}
              </div>

              {/* Sub-navigation inside Account Sheet */}
              <div className="flex items-center gap-1.5 p-1 rounded-full bg-white/[0.05]">
                <button
                  type="button"
                  onClick={() => {
                    setAccountViewTab('profile');
                    setErrorMsg(null);
                    setSuccessMsg(null);
                  }}
                  className={`flex-1 min-h-[32px] rounded-full text-xs font-medium transition-colors cursor-pointer ${
                    accountViewTab === 'profile'
                      ? 'bg-white/[0.15] text-[#F5F5F7]'
                      : 'text-[#8E8E93] hover:text-[#F5F5F7]'
                  }`}
                >
                  Tổng quan
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAccountViewTab('password');
                    setErrorMsg(null);
                    setSuccessMsg(null);
                  }}
                  className={`flex-1 min-h-[32px] rounded-full text-xs font-medium transition-colors cursor-pointer ${
                    accountViewTab === 'password'
                      ? 'bg-white/[0.15] text-[#F5F5F7]'
                      : 'text-[#8E8E93] hover:text-[#F5F5F7]'
                  }`}
                >
                  Mật khẩu
                </button>
                {session.isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setAccountViewTab('manage_users');
                      setErrorMsg(null);
                      setSuccessMsg(null);
                    }}
                    className={`flex-1 min-h-[32px] rounded-full text-xs font-medium transition-colors cursor-pointer ${
                      accountViewTab === 'manage_users'
                        ? 'bg-white/[0.15] text-[#F5F5F7]'
                        : 'text-[#8E8E93] hover:text-[#F5F5F7]'
                    }`}
                  >
                    Phân quyền
                  </button>
                )}
              </div>

              {accountViewTab === 'profile' && (
                <div className="space-y-3">
                  {session.isAdmin && onOpenAdminWorkspace && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenAdminWorkspace();
                      }}
                      className="w-full min-h-[42px] rounded-full bg-[#E4B872] hover:bg-[#E8C587] text-[13px] font-semibold text-[#0B0C0E] flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <ShieldCheck className="w-4 h-4" strokeWidth={1.8} />
                      <span>Mở Admin Center</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleLogout}
                    disabled={busy}
                    className="w-full min-h-[42px] rounded-full bg-white/[0.08] hover:bg-red-500/20 border border-white/[0.1] text-[13px] font-medium text-[#F5F5F7] hover:text-red-200 flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" strokeWidth={1.75} />
                    <span>Đăng xuất</span>
                  </button>
                </div>
              )}

              {accountViewTab === 'password' && (
                <form onSubmit={handlePasswordChange} className="space-y-3">
                  <input
                    type="password"
                    value={curPass}
                    onChange={(e) => setCurPass(e.target.value)}
                    placeholder="Mật khẩu hiện tại"
                    className="w-full min-h-[40px] px-4 rounded-2xl bg-black/40 border border-white/[0.1] text-[13px] text-[#F5F5F7] focus:outline-none focus:border-white/30"
                  />
                  <input
                    type="password"
                    value={newPass}
                    onChange={(e) => setNewPass(e.target.value)}
                    placeholder="Mật khẩu mới (tối thiểu 4 ký tự)"
                    className="w-full min-h-[40px] px-4 rounded-2xl bg-black/40 border border-white/[0.1] text-[13px] text-[#F5F5F7] focus:outline-none focus:border-white/30"
                  />
                  <button
                    type="submit"
                    className="w-full min-h-[40px] rounded-full bg-[#F5F5F7] hover:bg-white text-[13px] font-semibold text-[#0B0C0E] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Lưu mật khẩu mới</span>
                  </button>
                </form>
              )}

              {accountViewTab === 'manage_users' && session.isAdmin && (
                <div className="space-y-4">
                  {/* Add Account Form */}
                  <form
                    onSubmit={handleAdminCreateAccount}
                    className="rounded-2xl bg-white/[0.04] border border-white/[0.08] p-3.5 space-y-2.5"
                  >
                    <div className="text-xs font-medium text-[#AEAEB2]">
                      Thêm tài khoản mới
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={newAccUser}
                        onChange={(e) => setNewAccUser(e.target.value)}
                        placeholder="Tên đăng nhập"
                        className="min-h-[36px] px-3 rounded-xl bg-black/40 border border-white/[0.1] text-xs text-[#F5F5F7] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={newAccName}
                        onChange={(e) => setNewAccName(e.target.value)}
                        placeholder="Tên hiển thị"
                        className="min-h-[36px] px-3 rounded-xl bg-black/40 border border-white/[0.1] text-xs text-[#F5F5F7] focus:outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="password"
                        value={newAccPass}
                        onChange={(e) => setNewAccPass(e.target.value)}
                        placeholder="Mật khẩu"
                        className="min-h-[36px] px-3 rounded-xl bg-black/40 border border-white/[0.1] text-xs text-[#F5F5F7] focus:outline-none"
                      />
                      <select
                        value={newAccRole}
                        onChange={(e) => setNewAccRole(e.target.value as StudioRole)}
                        className="min-h-[36px] px-3 rounded-xl bg-black/60 border border-white/[0.1] text-xs text-[#F5F5F7] focus:outline-none"
                      >
                        <option value="editor">Thành viên</option>
                        <option value="admin">Admin</option>
                      </select>
                    </div>
                    <button
                      type="submit"
                      className="w-full min-h-[36px] rounded-full bg-[#F5F5F7] hover:bg-white text-xs font-semibold text-[#0B0C0E] flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Thêm tài khoản</span>
                    </button>
                  </form>

                  {/* Account List */}
                  <div className="space-y-2">
                    {loadingAccounts ? (
                      <div className="text-xs text-[#8E8E93] text-center py-4">
                        Đang tải...
                      </div>
                    ) : (
                      accounts.map((acc) => (
                        <div
                          key={acc.id}
                          className="rounded-xl bg-white/[0.03] border border-white/[0.07] px-3 py-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-[#F5F5F7] truncate">
                              {acc.displayName}
                            </div>
                            <div className="text-[11px] text-[#8E8E93] font-mono-tabular truncate">
                              @{acc.username}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleToggleAccountRole(acc)}
                              className={`min-h-[28px] px-2.5 rounded-full text-[11px] font-medium cursor-pointer transition-colors ${
                                acc.role === 'admin'
                                  ? 'bg-[#E4B872]/20 text-[#E4B872] border border-[#E4B872]/35'
                                  : 'bg-white/[0.07] text-[#AEAEB2] border border-white/[0.08]'
                              }`}
                            >
                              {acc.role === 'admin' ? 'Admin' : 'Thành viên'}
                            </button>
                            {acc.id !== session.userId && (
                              <button
                                type="button"
                                onClick={() => handleDeleteAccount(acc.id)}
                                aria-label={`Xóa ${acc.username}`}
                                className="w-7 h-7 rounded-full hover:bg-red-500/20 text-[#8E8E93] hover:text-red-300 flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
