import React, { useMemo, useState } from 'react';
import {
  Check,
  Crown,
  Loader2,
  Lock,
  Unlock,
  UserPlus,
  Users,
} from 'lucide-react';
import { AudienceScope, ResourceAccessRule } from '../types/template';
import { StudioAccountPublic } from '../template-studio/templateRepository';
import { RESOURCE_SCOPE_META } from '../utils/fontAccessControl';

export const AUDIENCE_SCOPE_OPTIONS: Array<{
  id: AudienceScope;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
  activeClass: string;
}> = [
  {
    id: 'all',
    label: 'Mọi người',
    Icon: Unlock,
    activeClass: 'bg-emerald-500/18 border-emerald-400/55 text-emerald-200',
  },
  {
    id: 'pro',
    label: 'Nhóm Pro',
    Icon: Crown,
    activeClass: 'bg-[#D4A359]/22 border-[#D4A359]/70 text-[#E8C587]',
  },
  {
    id: 'custom_users',
    label: 'Chỉ định',
    Icon: Users,
    activeClass: 'bg-sky-500/18 border-sky-400/55 text-sky-200',
  },
  {
    id: 'admin_only',
    label: 'Chỉ Admin',
    Icon: Lock,
    activeClass: 'bg-red-500/18 border-red-400/55 text-red-200',
  },
];

interface AudienceRuleEditorProps {
  rule: ResourceAccessRule;
  resourceLabel: string;
  accounts: StudioAccountPublic[];
  saving?: boolean;
  compact?: boolean;
  onChangeRule: (nextRule: ResourceAccessRule) => void | Promise<void>;
}

export const AudienceRuleEditor: React.FC<AudienceRuleEditorProps> = ({
  rule,
  resourceLabel,
  accounts,
  saving = false,
  compact = false,
  onChangeRule,
}) => {
  const [customUsernameDraft, setCustomUsernameDraft] = useState('');

  const memberAccounts = useMemo(
    () => accounts.filter((a) => a.role !== 'admin'),
    [accounts]
  );

  const allowedUsers = rule.allowedUsernames ?? [];

  const allKnownMemberUsernames = useMemo(
    () =>
      Array.from(
        new Set([
          ...memberAccounts.map((a) => a.username.toLowerCase()),
          ...allowedUsers,
        ])
      ),
    [memberAccounts, allowedUsers]
  );

  const handleSelectScope = (scope: AudienceScope) => {
    if (scope === 'custom_users') {
      void onChangeRule({
        scope: 'custom_users',
        allowedUsernames: rule.allowedUsernames ?? [],
        updatedAt: Date.now(),
      });
      return;
    }
    void onChangeRule({
      scope,
      updatedAt: Date.now(),
    });
  };

  const handleToggleUser = (username: string) => {
    const clean = username.trim().toLowerCase();
    if (!clean) return;
    const nextList = allowedUsers.includes(clean)
      ? allowedUsers.filter((u) => u !== clean)
      : [...allowedUsers, clean];
    void onChangeRule({
      scope: 'custom_users',
      allowedUsernames: nextList,
      updatedAt: Date.now(),
    });
  };

  const handleAddCustomUsername = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = customUsernameDraft.trim().toLowerCase();
    if (!clean) return;
    if (!allowedUsers.includes(clean)) {
      void onChangeRule({
        scope: 'custom_users',
        allowedUsernames: [...allowedUsers, clean],
        updatedAt: Date.now(),
      });
    }
    setCustomUsernameDraft('');
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="text-[11px] text-[#9CA3AF]">
          <span className="font-medium text-[#D1D5DB]">Phạm vi sử dụng:</span>{' '}
          <span className={RESOURCE_SCOPE_META[rule.scope].toneClass}>
            {rule.scope === 'custom_users'
              ? `${allowedUsers.length} tài khoản được phép`
              : RESOURCE_SCOPE_META[rule.scope].label}
          </span>
        </div>
        {saving && <Loader2 className="w-3.5 h-3.5 text-[#D4A359] animate-spin shrink-0" />}
      </div>

      <div
        className={`grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-xl bg-[#0B0C0E] border border-white/10 ${
          compact ? '' : ''
        }`}
      >
        {AUDIENCE_SCOPE_OPTIONS.map((opt) => {
          const Icon = opt.Icon;
          const active = rule.scope === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleSelectScope(opt.id)}
              title={RESOURCE_SCOPE_META[opt.id].description}
              className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                active
                  ? opt.activeClass
                  : 'border-transparent text-[#9CA3AF] hover:text-[#F5F5F7] hover:bg-white/[0.04]'
              }`}
            >
              <Icon className="w-3 h-3 shrink-0" />
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>

      <p className="text-[11px] text-[#9CA3AF] leading-relaxed">
        {RESOURCE_SCOPE_META[rule.scope].description}
      </p>

      {rule.scope === 'custom_users' && (
        <div className="p-3 rounded-xl border border-white/10 bg-[#0E1015] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="text-[#D1D5DB] font-medium">
              Chọn tài khoản được phép dùng &ldquo;{resourceLabel}&rdquo; (Admin luôn có toàn quyền):
            </span>
            <div className="flex items-center gap-2 shrink-0">
              {allKnownMemberUsernames.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    void onChangeRule({
                      scope: 'custom_users',
                      allowedUsernames: allKnownMemberUsernames,
                      updatedAt: Date.now(),
                    })
                  }
                  className="text-[#D4A359] hover:underline font-semibold cursor-pointer"
                >
                  Chọn tất cả
                </button>
              )}
              {allowedUsers.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    void onChangeRule({
                      scope: 'custom_users',
                      allowedUsernames: [],
                      updatedAt: Date.now(),
                    })
                  }
                  className="text-[#9CA3AF] hover:text-red-300 cursor-pointer"
                >
                  Bỏ chọn hết
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {allKnownMemberUsernames.map((uname) => {
              const acc = memberAccounts.find(
                (a) => a.username.toLowerCase() === uname
              );
              const checked = allowedUsers.includes(uname);
              return (
                <button
                  key={uname}
                  type="button"
                  onClick={() => handleToggleUser(uname)}
                  className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                    checked
                      ? 'bg-sky-500/20 border-sky-400/60 text-sky-100'
                      : 'bg-[#14161B] border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
                  }`}
                >
                  <span
                    className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
                      checked
                        ? 'bg-sky-400 border-sky-400 text-[#0B0C0E]'
                        : 'border-white/25'
                    }`}
                  >
                    {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                  </span>
                  <span>
                    {acc ? `${acc.displayName} (@${uname})` : `@${uname}`}
                  </span>
                </button>
              );
            })}

            <form onSubmit={handleAddCustomUsername} className="flex items-center gap-1">
              <input
                type="text"
                value={customUsernameDraft}
                onChange={(e) => setCustomUsernameDraft(e.target.value)}
                placeholder="Thêm @username..."
                className="min-h-[32px] w-36 px-2.5 rounded-lg bg-[#14161B] border border-white/12 focus:border-sky-400 focus:outline-none text-[11px] text-[#F5F5F7]"
              />
              <button
                type="submit"
                className="min-h-[32px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/12 text-[11px] font-semibold text-[#E5E7EB] flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <UserPlus className="w-3 h-3" />
                <span>Thêm</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
