// src/components/Navbar.tsx - QUARTR/LINEAR STYLE with Light Theme for Blog
'use client'
import { hasPremiumAccess } from '@/lib/premiumAccess'
import { useState, useRef, useEffect, useMemo } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Disclosure } from '@headlessui/react'
import Image from 'next/image'
import {
  Bars3Icon,
  XMarkIcon,
  UserIcon,
  Cog6ToothIcon,
  ArrowRightOnRectangleIcon,
  EnvelopeIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  ChartBarIcon,
  UsersIcon,
  CalendarDaysIcon,
  GlobeAltIcon,
  BuildingLibraryIcon,
  ArrowRightIcon,
  RocketLaunchIcon,
  PresentationChartLineIcon,
  BriefcaseIcon,
  BeakerIcon,
  CalculatorIcon,
} from '@heroicons/react/24/outline'
import { supabase } from '@/lib/supabaseClient'
import { getSearchSuggestions, type SearchResult } from '@/lib/searchSuggestions'
import { usePathname } from 'next/navigation'

// Search Bar Component with Light Theme Support
function SearchBar({
  onNavigate,
  isLightTheme = false,
  isSignedIn = false,
}: {
  onNavigate?: () => void;
  isLightTheme?: boolean;
  isSignedIn?: boolean;
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  // Vorschläge direkt aus dem Feldinhalt ableiten statt per Effekt in einen State
  // zu schreiben: so hinken sie dem Getippten bei Enter nie einen Schritt hinterher.
  // Aktien führen ohne Anmeldung auf die öffentliche Aktienseite, sonst in die Analyse.
  const query = searchTerm.trim();
  const suggestions = useMemo(() => getSearchSuggestions(query, { signedIn: isSignedIn }), [query, isSignedIn]);
  const showSuggestions = isFocused && query !== '';

  useEffect(() => {
    function handleClickOutside(event: Event) {
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setIsFocused(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelectResult = (result: SearchResult) => {
    setSearchTerm('');
    setIsFocused(false);
    onNavigate?.();
    router.push(result.href);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      // Ohne Treffer bleibt die Seite stehen: Eine Ergebnisseite gibt es nicht,
      // unter dem Feld steht dann der Hinweis "Keine Ergebnisse".
      if (suggestions.length > 0) handleSelectResult(suggestions[0]);
      else setIsFocused(true);
    }
  };

  return (
    <div className="relative" ref={searchRef}>
      <div className="relative flex items-center">
        <MagnifyingGlassIcon className={`absolute left-3 h-4 w-4 z-10 ${isLightTheme ? 'text-gray-400' : 'text-neutral-500'}`} />
        <input
          type="text"
          placeholder="Suche..."
          value={searchTerm}
          onChange={(e) => {
            setSearchTerm(e.target.value);
            setIsFocused(true);
          }}
          onFocus={() => setIsFocused(true)}
          onKeyDown={handleKeyDown}
          className={`w-full pl-9 pr-4 py-2 text-sm rounded-lg transition-colors focus:outline-none ${
            isLightTheme
              ? 'bg-gray-100 border border-gray-200 text-gray-900 placeholder-gray-400 focus:border-gray-300 focus:ring-1 focus:ring-gray-300'
              : 'bg-neutral-900 border border-neutral-800 text-white placeholder-neutral-500 focus:border-neutral-700'
          }`}
        />
      </div>

      {showSuggestions && suggestions.length > 0 && (
        <div className={`absolute top-full left-0 right-0 mt-2 rounded-xl shadow-2xl overflow-hidden z-50 max-h-80 overflow-y-auto ${
          isLightTheme ? 'bg-white border border-gray-200' : 'bg-neutral-900 border border-neutral-800'
        }`}>
          <div className="p-1">
            {suggestions.map((result) => (
              <button
                key={`${result.type}-${result.id}`}
                onClick={() => handleSelectResult(result)}
                className={`w-full px-3 py-2.5 text-left transition-colors rounded-lg group ${
                  isLightTheme ? 'hover:bg-gray-50' : 'hover:bg-neutral-800'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                    result.type === 'stock' ? 'bg-emerald-500/10' : 'bg-blue-500/10'
                  }`}>
                    <span className={`text-xs font-semibold ${
                      result.type === 'stock' ? 'text-emerald-600' : 'text-blue-600'
                    }`}>
                      {result.title.slice(0, 2)}
                    </span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className={`text-sm font-medium ${isLightTheme ? 'text-gray-900' : 'text-white'}`}>{result.title}</div>
                    <div className={`text-xs truncate ${isLightTheme ? 'text-gray-500' : 'text-neutral-500'}`}>{result.subtitle}</div>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {showSuggestions && suggestions.length === 0 && (
        <p
          role="status"
          className={`absolute top-full left-0 right-0 mt-2 px-3 py-2.5 rounded-xl shadow-2xl z-50 text-sm break-words ${
            isLightTheme ? 'bg-white border border-gray-200 text-gray-500' : 'bg-neutral-900 border border-neutral-800 text-neutral-400'
          }`}
        >
          Keine Ergebnisse für &quot;{query}&quot;
        </p>
      )}
    </div>
  );
}

// User Dropdown Component
function UserDropdown({ user, profile, isLightTheme = false }: { user: any; profile: any; isLightTheme?: boolean }) {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    function handleClickOutside(event: Event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const getInitials = () => {
    if (profile?.first_name) {
      return profile.first_name.charAt(0).toUpperCase();
    }
    return (user.email || '').charAt(0).toUpperCase();
  };

  const getDisplayName = () => {
    if (profile?.first_name) {
      return profile.first_name + (profile.last_name ? ` ${profile.last_name}` : '');
    }
    return (user.email || '').split('@')[0];
  };

  const isPremium = hasPremiumAccess(profile);

  const handleLogout = async () => {
    setIsOpen(false);
    await supabase.auth.signOut();
    router.replace('/auth/signin');
  };

  const handleNavigation = (path: string) => {
    router.push(path);
    setIsOpen(false);
  };

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-8 h-8 rounded-full bg-emerald-500 flex items-center justify-center text-black text-sm font-semibold hover:bg-emerald-400 transition-colors"
      >
        {getInitials()}
      </button>

      {isOpen && (
        <div className={`absolute right-0 mt-3 w-72 rounded-xl shadow-2xl z-50 overflow-hidden ${
          isLightTheme ? 'bg-white border border-gray-200' : 'bg-neutral-900 border border-neutral-800'
        }`}>
          {/* User Info */}
          <div className={`p-4 border-b ${isLightTheme ? 'border-gray-100' : 'border-neutral-800'}`}>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-emerald-500 flex items-center justify-center text-black font-semibold">
                {getInitials()}
              </div>
              <div className="flex-1 min-w-0">
                <div className={`font-medium text-sm truncate ${isLightTheme ? 'text-gray-900' : 'text-white'}`}>{getDisplayName()}</div>
                <div className={`text-xs truncate ${isLightTheme ? 'text-gray-500' : 'text-neutral-500'}`}>{user.email}</div>
              </div>
              {isPremium && (
                <span className="px-2 py-0.5 bg-yellow-500/10 text-yellow-600 rounded text-xs font-medium">
                  Premium
                </span>
              )}
            </div>
          </div>

          {/* Menu Items */}
          <div className="p-2">
            <button
              onClick={() => handleNavigation('/profile')}
              className={`flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-left transition-colors group ${
                isLightTheme ? 'hover:bg-gray-50' : 'hover:bg-neutral-800'
              }`}
            >
              <UserIcon className={`w-4 h-4 ${isLightTheme ? 'text-gray-400 group-hover:text-gray-600' : 'text-neutral-500 group-hover:text-neutral-300'}`} />
              <span className={`text-sm ${isLightTheme ? 'text-gray-600 group-hover:text-gray-900' : 'text-neutral-300 group-hover:text-white'}`}>Profil</span>
            </button>

            <button
              onClick={() => handleNavigation('/settings')}
              className={`flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-left transition-colors group ${
                isLightTheme ? 'hover:bg-gray-50' : 'hover:bg-neutral-800'
              }`}
            >
              <Cog6ToothIcon className={`w-4 h-4 ${isLightTheme ? 'text-gray-400 group-hover:text-gray-600' : 'text-neutral-500 group-hover:text-neutral-300'}`} />
              <span className={`text-sm ${isLightTheme ? 'text-gray-600 group-hover:text-gray-900' : 'text-neutral-300 group-hover:text-white'}`}>Einstellungen</span>
            </button>

            <button
              onClick={() => {
                setIsOpen(false);
                window.location.href = 'mailto:team@finclue.de';
              }}
              className={`flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-left transition-colors group ${
                isLightTheme ? 'hover:bg-gray-50' : 'hover:bg-neutral-800'
              }`}
            >
              <EnvelopeIcon className={`w-4 h-4 ${isLightTheme ? 'text-gray-400 group-hover:text-gray-600' : 'text-neutral-500 group-hover:text-neutral-300'}`} />
              <span className={`text-sm ${isLightTheme ? 'text-gray-600 group-hover:text-gray-900' : 'text-neutral-300 group-hover:text-white'}`}>Support</span>
            </button>

            <div className={`my-2 h-px ${isLightTheme ? 'bg-gray-100' : 'bg-neutral-800'}`}></div>

            <button
              onClick={handleLogout}
              className="flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-left hover:bg-red-500/10 transition-colors group"
            >
              <ArrowRightOnRectangleIcon className="w-4 h-4 text-gray-400 group-hover:text-red-500" />
              <span className="text-sm text-gray-500 group-hover:text-red-500">Abmelden</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Guest Actions Component with Light Theme Support
function GuestActions({ isLightTheme = false }: { isLightTheme?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <Link
        href="/auth/signin"
        className={`px-3 py-1.5 text-sm transition-colors ${
          isLightTheme ? 'text-gray-500 hover:text-gray-900' : 'text-neutral-400 hover:text-white'
        }`}
      >
        Anmelden
      </Link>
      <Link
        href="/auth/signup"
        className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-black font-medium rounded-lg text-sm transition-colors"
      >
        Registrieren
      </Link>
    </div>
  );
}

// Nav Link Component with Light Theme Support
function NavLink({ href, children, isLightTheme = false }: { href: string; children: React.ReactNode; isLightTheme?: boolean }) {
  const pathname = usePathname()
  const isActive = pathname === href || pathname.startsWith(href + '/')

  return (
    <Link
      href={href}
      className={`px-3 py-2 text-sm font-medium rounded-lg transition-colors ${
        isLightTheme
          ? isActive ? 'text-gray-900' : 'text-gray-500 hover:text-gray-900'
          : isActive ? 'text-white' : 'text-neutral-400 hover:text-neutral-200'
      }`}
    >
      {children}
    </Link>
  )
}

// Dropdown Links Data — grouped into Analyse / Kalender so the dropdown reads
// as a "product browser" rather than a flat list. Visually monochrome by design;
// emerald only enters on hover (icon tint) and in the footer accent.
type ProduktLink = {
  href: string
  label: string
  description: string
  icon: typeof ChartBarIcon
}

const produkteSections: { title: string; links: ProduktLink[] }[] = [
  {
    title: 'Analyse',
    links: [
      { href: '/analyse', label: 'Aktien-Analyse', description: '10.000+ Aktien', icon: PresentationChartLineIcon },
      { href: '/depot', label: 'Depot-Tracker', description: 'Rendite & Risikoanalyse', icon: BriefcaseIcon },
      { href: '/superinvestor', label: 'Super-Investoren', description: 'Portfolio Tracking', icon: UsersIcon },
      { href: '/politiker', label: 'Politiker-Trades', description: 'US-Kongress Offenlegungen', icon: BuildingLibraryIcon },
      { href: '/tools/aktien-simulator', label: 'Aktien-Simulator', description: 'Wie viele Aktien brauchst du?', icon: BeakerIcon },
      { href: '/tools/altersvorsorgedepot-rechner', label: 'Altersvorsorgedepot', description: 'Rechner zur Förderung ab 2027', icon: CalculatorIcon },
    ],
  },
  {
    title: 'Kalender',
    links: [
      { href: '/earnings-calendar', label: 'Earnings Kalender', description: 'Quartalszahlen Termine', icon: CalendarDaysIcon },
      { href: '/ipo-calendar', label: 'IPO Kalender', description: 'Börsengänge aus SEC EDGAR', icon: RocketLaunchIcon },
      { href: '/economic-calendar', label: 'Wirtschaftskalender', description: 'Makro-Termine', icon: GlobeAltIcon },
    ],
  },
]

// Flat list for the mobile drawer + any other consumer that needs a simple iterable.
const produkteLinks: ProduktLink[] = produkteSections.flatMap((s) => s.links)

export default function Navbar() {
  const [user, setUser] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const pathname = usePathname()

  // Check if we're on a blog page for light theme
  const isLightTheme = pathname.startsWith('/blog')

  useEffect(() => {
    let mounted = true;

    async function loadUser() {
      try {
        const { data: { session }, error } = await supabase.auth.getSession();

        if (mounted) {
          if (error) {
            setUser(null);
            setProfile(null);
          } else if (session?.user) {
            setUser(session.user);
            loadProfile(session.user.id);
          } else {
            setUser(null);
            setProfile(null);
          }
          setLoading(false);
        }
      } catch (error) {
        if (mounted) {
          setUser(null);
          setProfile(null);
          setLoading(false);
        }
      }
    }

    async function loadProfile(userId: string) {
      try {
        const { data: profileData, error } = await supabase
          .from('profiles')
          .select('user_id, is_premium, subscription_status, first_name, last_name, email_verified')
          .eq('user_id', userId)
          .maybeSingle();

        if (mounted) {
          if (error) {
            setProfile({ user_id: userId, is_premium: false });
          } else {
            setProfile(profileData);
          }
        }
      } catch (error) {
        if (mounted) {
          setProfile({ user_id: userId, is_premium: false });
        }
      }
    }

    loadUser();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (mounted) {
        if (session?.user) {
          setUser(session.user);
          loadProfile(session.user.id);
        } else {
          setUser(null);
          setProfile(null);
        }
        setLoading(false);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // Hide main navbar in superinvestor section (has its own contextual navbar)
  if (pathname.startsWith('/superinvestor')) {
    return null
  }

  const isFixed = !pathname.startsWith('/analyse')

  return (
    <nav className={`${isFixed ? 'fixed top-0 left-0 right-0' : 'relative'} z-50 border-b ${
      isLightTheme
        ? 'bg-white border-gray-200'
        : 'bg-[#0F0F11]/80 backdrop-blur-xl border-neutral-800/50'
    }`}>
      <div className="max-w-screen-2xl mx-auto px-6 h-16 flex items-center justify-between">

        {/* Left: Logo */}
        <Link href="/" className="flex items-center gap-2.5">
          <Image
            src="/logos/logo-transparent-white.svg"
            alt="Finclue Logo"
            width={32}
            height={32}
            className="w-8 h-8"
          />
          <span className={`font-semibold text-lg tracking-tight ${isLightTheme ? 'text-gray-900' : 'text-white'}`}>Finclue</span>
        </Link>

        {/* Center: Navigation Links (Desktop) */}
        <div className="hidden lg:flex items-center gap-1">
          {/* Produkte Dropdown */}
          <div className="relative group">
            <button className={`group/btn flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors ${
              isLightTheme
                ? 'text-gray-500 hover:text-gray-900'
                : 'text-neutral-400 hover:text-neutral-200'
            }`}>
              Produkte
              <PlusIcon className={`w-3 h-3 transition-colors ${
                isLightTheme
                  ? 'text-gray-400 group-hover/btn:text-gray-600'
                  : 'text-neutral-500 group-hover/btn:text-neutral-300'
              }`} />
            </button>
            <div className="absolute left-0 top-full pt-2 opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200">
              <div className={`w-[560px] rounded-2xl shadow-2xl overflow-hidden backdrop-blur-xl ${
                isLightTheme
                  ? 'bg-white/95 border border-gray-200'
                  : 'bg-neutral-950/95 border border-white/[0.08]'
              }`}>
                {/* Sections grid */}
                <div className="grid grid-cols-2 gap-x-2 p-3">
                  {produkteSections.map((section) => (
                    <div key={section.title} className="space-y-1">
                      <div className={`px-3 pt-2 pb-1.5 text-[10px] font-semibold tracking-[0.14em] uppercase ${
                        isLightTheme ? 'text-gray-400' : 'text-neutral-500'
                      }`}>
                        {section.title}
                      </div>
                      {section.links.map((link) => {
                        const Icon = link.icon
                        return (
                          <Link
                            key={link.href}
                            href={link.href}
                            className={`group/item flex items-start gap-3 px-3 py-2.5 rounded-xl transition-colors ${
                              isLightTheme ? 'hover:bg-gray-50' : 'hover:bg-white/[0.04]'
                            }`}
                          >
                            <div
                              className={`flex-shrink-0 w-9 h-9 rounded-lg flex items-center justify-center transition-colors ${
                                isLightTheme
                                  ? 'bg-gray-100 text-gray-500 group-hover/item:bg-emerald-50 group-hover/item:text-emerald-600'
                                  : 'bg-white/[0.04] text-neutral-400 group-hover/item:bg-emerald-500/10 group-hover/item:text-emerald-400'
                              }`}
                            >
                              <Icon className="w-4 h-4" strokeWidth={2} />
                            </div>
                            <div className="min-w-0 flex-1 pt-0.5">
                              <div className={`text-sm font-semibold leading-tight ${
                                isLightTheme ? 'text-gray-900' : 'text-white'
                              }`}>
                                {link.label}
                              </div>
                              <div className={`text-xs mt-1 leading-snug ${
                                isLightTheme ? 'text-gray-500' : 'text-neutral-400'
                              }`}>
                                {link.description}
                              </div>
                            </div>
                          </Link>
                        )
                      })}
                    </div>
                  ))}
                </div>

                {/* Footer CTA strip */}
                <Link
                  href="/features"
                  className={`flex items-center justify-between px-5 py-3 border-t transition-colors group/cta ${
                    isLightTheme
                      ? 'border-gray-200 bg-gray-50/70 hover:bg-gray-100'
                      : 'border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className="relative flex h-1.5 w-1.5">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    </span>
                    <span className={`text-sm font-medium ${isLightTheme ? 'text-gray-900' : 'text-white'}`}>
                      Alle Features ansehen
                    </span>
                  </div>
                  <ArrowRightIcon className={`w-4 h-4 transition-transform group-hover/cta:translate-x-0.5 ${
                    isLightTheme ? 'text-gray-500' : 'text-neutral-400'
                  }`} />
                </Link>
              </div>
            </div>
          </div>

          <NavLink href="/depot" isLightTheme={isLightTheme}>Depot</NavLink>
          <NavLink href="/features" isLightTheme={isLightTheme}>Features</NavLink>
          <NavLink href="/lexikon" isLightTheme={isLightTheme}>Lexikon</NavLink>
          <NavLink href="/blog" isLightTheme={isLightTheme}>Blog</NavLink>
          <NavLink href="/pricing" isLightTheme={isLightTheme}>Preise</NavLink>
        </div>

        {/* Right: Search + User */}
        <div className="flex items-center gap-4">
          {/* Search (Desktop) */}
          <div className="hidden md:block w-48">
            <SearchBar isLightTheme={isLightTheme} isSignedIn={!!user} />
          </div>

          {/* User Menu */}
          <div className="hidden md:block">
            {loading ? (
              <div className={`w-8 h-8 rounded-full animate-pulse ${isLightTheme ? 'bg-gray-200' : 'bg-neutral-800'}`}></div>
            ) : user ? (
              <UserDropdown user={user} profile={profile} isLightTheme={isLightTheme} />
            ) : (
              <GuestActions isLightTheme={isLightTheme} />
            )}
          </div>

          {/* Mobile Menu Button */}
          <Disclosure>
            {({ open, close }) => (
              <>
                <Disclosure.Button className={`lg:hidden p-2 rounded-lg transition-colors ${
                  isLightTheme
                    ? 'text-gray-500 hover:text-gray-900 hover:bg-gray-100'
                    : 'text-neutral-400 hover:text-white hover:bg-neutral-800'
                }`}>
                  {open ? <XMarkIcon className="h-5 w-5" /> : <Bars3Icon className="h-5 w-5" />}
                </Disclosure.Button>

                {/* Mobile Panel */}
                <Disclosure.Panel className={`absolute top-full left-0 right-0 border-b lg:hidden ${
                  isLightTheme ? 'bg-white border-gray-200' : 'bg-[#0F0F11] border-neutral-800'
                }`}>
                  <div className="px-6 py-4 space-y-4">
                    {/* Mobile Search */}
                    <SearchBar onNavigate={close} isLightTheme={isLightTheme} isSignedIn={!!user} />

                    {/* Mobile Navigation */}
                    <div className="space-y-1">
                      <div className={`px-2 py-2 text-xs font-medium uppercase tracking-wider ${
                        isLightTheme ? 'text-gray-400' : 'text-neutral-500'
                      }`}>
                        Produkte
                      </div>
                      {produkteLinks.map((link) => (
                        <Link
                          key={link.href}
                          href={link.href}
                          onClick={() => close()}
                          className={`block px-3 py-2.5 text-sm rounded-lg transition-colors ${
                            isLightTheme
                              ? 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
                              : 'text-neutral-300 hover:text-white hover:bg-neutral-800'
                          }`}
                        >
                          {link.label}
                        </Link>
                      ))}
                    </div>

                    <div className="space-y-1">
                      <Link
                        href="/depot"
                        onClick={() => close()}
                        className={`block px-3 py-2.5 text-sm rounded-lg transition-colors ${
                          isLightTheme
                            ? 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
                            : 'text-neutral-300 hover:text-white hover:bg-neutral-800'
                        }`}
                      >
                        Depot
                      </Link>
                      <Link
                        href="/features"
                        onClick={() => close()}
                        className={`block px-3 py-2.5 text-sm rounded-lg transition-colors ${
                          isLightTheme
                            ? 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
                            : 'text-neutral-300 hover:text-white hover:bg-neutral-800'
                        }`}
                      >
                        Features
                      </Link>
                      <Link
                        href="/lexikon"
                        onClick={() => close()}
                        className={`block px-3 py-2.5 text-sm rounded-lg transition-colors ${
                          isLightTheme
                            ? 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
                            : 'text-neutral-300 hover:text-white hover:bg-neutral-800'
                        }`}
                      >
                        Lexikon
                      </Link>
                      <Link
                        href="/blog"
                        onClick={() => close()}
                        className={`block px-3 py-2.5 text-sm rounded-lg transition-colors ${
                          isLightTheme
                            ? 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
                            : 'text-neutral-300 hover:text-white hover:bg-neutral-800'
                        }`}
                      >
                        Blog
                      </Link>
                      <Link
                        href="/pricing"
                        onClick={() => close()}
                        className={`block px-3 py-2.5 text-sm rounded-lg transition-colors ${
                          isLightTheme
                            ? 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
                            : 'text-neutral-300 hover:text-white hover:bg-neutral-800'
                        }`}
                      >
                        Preise
                      </Link>
                    </div>

                    {/* Mobile User */}
                    <div className={`pt-4 border-t ${isLightTheme ? 'border-gray-100' : 'border-neutral-800'}`}>
                      {loading ? (
                        <div className={`w-full h-10 rounded-lg animate-pulse ${isLightTheme ? 'bg-gray-100' : 'bg-neutral-800'}`}></div>
                      ) : user ? (
                        <UserDropdown user={user} profile={profile} isLightTheme={isLightTheme} />
                      ) : (
                        <GuestActions isLightTheme={isLightTheme} />
                      )}
                    </div>
                  </div>
                </Disclosure.Panel>
              </>
            )}
          </Disclosure>
        </div>
      </div>
    </nav>
  )
}
