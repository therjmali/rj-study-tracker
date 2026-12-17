import { memo } from 'react';
import { User as UserIcon } from 'lucide-react';
import { motion } from 'framer-motion';
import type { AppTab } from '../../types';

const MAIN_TABS: { id: AppTab; label: string; icon: string; activeIcon: string }[] = [
  { id: 'dashboard', label: 'Home', icon: '🏠', activeIcon: '🏡' },
  { id: 'syllabus', label: 'Syllabus', icon: '📚', activeIcon: '📖' },
  { id: 'charts', label: 'Statistics', icon: '📊', activeIcon: '📈' },
  { id: 'revision', label: 'Review', icon: '🧠', activeIcon: '🧠' },
  { id: 'gamification', label: 'AI Tutor', icon: '🤖', activeIcon: '🤖' },
];

interface Props {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  onOpenProfile: () => void;
  srsDueCount?: number;
}

function SideNavInner({ activeTab, onTabChange, onOpenProfile, srsDueCount = 0 }: Props) {
  return (
    // The outer column stretches the full height of the page (so the divider and tint reach the bottom);
    // the inner panel sticks under the header and is sized by its content — so "Profile & Settings" is always
    // visible right under the tabs, whatever the screen height, orientation, banner or zoom level.
    <div className="hidden lg:block w-52 shrink-0 border-r border-border/15 material-thin">
    <aside className="sticky top-14 flex flex-col max-h-[calc(100vh-3.5rem)] overflow-y-auto" aria-label="Primary navigation">
      <nav className="p-3 space-y-1">
        {MAIN_TABS.map(tab => {
          const isActive = activeTab === tab.id;
          return (
            <button key={tab.id} type="button" onClick={() => onTabChange(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[13px] font-medium transition-all duration-150 active:scale-[0.97]
                ${isActive
                  ? 'text-primary font-semibold'
                  : 'text-muted-foreground hover:text-foreground hover:bg-card/50 border border-transparent'}`}>
              {isActive && (
                <motion.div layoutId="sideNavActive"
                  className="absolute inset-0 rounded-xl bg-primary/10 border border-primary/15"
                  transition={{ type: 'spring', stiffness: 500, damping: 35, mass: 0.6 }} />
              )}
              <span className="text-sm relative z-10" aria-hidden>{isActive ? tab.activeIcon : tab.icon}</span>
              <span className={`relative z-10 ${isActive ? 'font-bold' : ''}`}>{tab.label}</span>
              {tab.id === 'revision' && srsDueCount > 0 && (
                <span className="ml-auto relative z-10 min-w-[22px] h-5 px-1 rounded-full bg-primary text-xs font-bold text-primary-foreground flex items-center justify-center shadow-sm shadow-primary/20">
                  {srsDueCount > 9 ? '9+' : srsDueCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>
      <div className="mx-3 mt-1 mb-3 pt-3 border-t border-border/15 space-y-0.5">
        <button type="button" onClick={onOpenProfile}
          className="w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[13px] font-medium text-muted-foreground hover:text-foreground hover:bg-card/40 transition-all duration-200 active:scale-[0.98]">
          <UserIcon className="w-4 h-4" aria-hidden />
          <span>Profile &amp; Settings</span>
        </button>
      </div>
    </aside>
    </div>
  );
}

const SideNav = memo(SideNavInner);
export default SideNav;
