// mobile/app/(tabs)/ai.tsx — Finclue AI (dieselbe Route wie im Web: /api/ai/chat)
import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet,
  KeyboardAvoidingView, Platform, Keyboard, Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import SideDrawer, { DrawerButton } from '../../components/SideDrawer';
import QuarterMark, { QuarterLoader, LoadingBlock } from '../../components/ui/QuarterMark';
import { IconButton } from '../../components/ui/Controls';
import AiBlockView, { AiTable } from '../../components/ai/AiBlocks';
import { theme, type } from '../../lib/theme';
import {
  askFinclueAi, loadAiSetup, looksLikeDepotQuestion, nbsp, parseAnswer,
  storedDepotChoice, storeDepotChoice,
  type AiBlock, type AiContext, type AiQuota, type Exchange,
} from '../../lib/finclueAi';

// Dieselben Einstiegsfragen wie auf finclue.de
const SUGGESTIONS = [
  'Was bewegt heute die Börse?',
  'Wie teuer ist Nvidia im Vergleich zu den letzten 10 Jahren?',
  'Was hat Warren Buffett zuletzt gekauft und verkauft?',
  'Coca-Cola oder PepsiCo: Wer arbeitet profitabler?',
];
const DEPOT_SUGGESTION = 'Wie steht mein Depot?';
const PRIVACY_URL = 'https://finclue.de/privacy#ki';

// ── Antworttext ──────────────────────────────────────────────────────────
// Die Antworten kommen mit einfacher Auszeichnung: **fett**, Verweise,
// Aufzählungen, Überschriften und Tabellen mit senkrechten Strichen.

function Inline({ text, style }: { text: string; style: any }) {
  const pieces = nbsp(text).split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g).filter(Boolean);
  return (
    <Text style={style}>
      {pieces.map((piece, i) => {
        if (piece.startsWith('**') && piece.endsWith('**')) return <Text key={i} style={a.bold}>{piece.slice(2, -2)}</Text>;
        const link = piece.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
        if (link) return <Text key={i} style={a.link} onPress={() => Linking.openURL(link[2])}>{link[1]}</Text>;
        return piece.replace(/\*\*/g, '');
      })}
    </Text>
  );
}

const tableCells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim().replace(/\*\*/g, ''));
const isTableLine = (line: string) => line.trim().startsWith('|');
const isTableRule = (line: string) => /^\|?[\s:|-]+\|?$/.test(line.trim()) && line.includes('-');

function Body({ text }: { text: string }) {
  const lines = text.replace(/\r/g, '').split('\n');
  const out: React.ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (isTableLine(line)) {
      const block: string[] = [];
      while (i < lines.length && isTableLine(lines[i])) block.push(lines[i++]);
      i--;
      const rows = block.filter(l => !isTableRule(l)).map(tableCells);
      if (rows.length > 1) out.push(<View key={`t${i}`} style={a.table}><AiTable columns={rows[0]} rows={rows.slice(1)} /></View>);
      continue;
    }
    const heading = line.match(/^#{1,4}\s+(.*)$/);
    if (heading) { out.push(<Inline key={i} text={heading[1].replace(/\*\*/g, '')} style={a.heading} />); continue; }
    const bullet = line.match(/^(?:[-•*]|\d+[.)])\s+(.*)$/);
    if (bullet) {
      out.push(
        <View key={i} style={a.bulletRow}>
          <View style={a.bulletDot} />
          <Inline text={bullet[1]} style={[a.text, { flex: 1 }]} />
        </View>,
      );
      continue;
    }
    out.push(<Inline key={i} text={line} style={a.text} />);
  }
  return <View style={{ gap: 9 }}>{out}</View>;
}

// ── Antwortblatt ─────────────────────────────────────────────────────────

function AnswerSheet({ exchange, last, busy, onAsk, onDepot }: {
  exchange: Exchange;
  last: boolean;
  busy: boolean;
  onAsk: (frage: string) => void;
  onDepot: () => void;
}) {
  const { text, status, schritte, payload } = exchange;
  const running = status === 'laeuft';
  const { head, parts } = parseAnswer(text);
  const byId = new Map<string, AiBlock>(exchange.blocks.map(b => [b.id, b]));
  const done = schritte.filter(step => step.status !== 'laeuft').length;
  const filled = status === 'fertig' ? 4 : running ? Math.min(3, done + (text ? 1 : 0)) : 0;
  const check = payload?.pruefung;
  const sources = payload?.quellen ?? [];
  const openSteps = schritte.filter(step => step.status === 'laeuft');

  return (
    <View style={s.sheet} accessibilityState={{ busy: running }}>
      <View style={s.sheetHead}>
        <QuarterMark filled={filled} size={13} light />
        <Text style={s.sheetLabel}>Finclue AI</Text>
      </View>

      {/* Arbeitsschritte, solange noch kein Text da ist */}
      {running && !text && (
        <View style={{ gap: 7 }}>
          {schritte.map(step => (
            <View key={step.id} style={s.stepRow}>
              {step.status === 'laeuft'
                ? <QuarterLoader size={11} light />
                : <Ionicons name={step.status === 'fehler' ? 'remove' : 'checkmark'} size={12} color={theme.paper.muted} />}
              <Text style={[s.stepText, step.status === 'laeuft' && s.stepTextActive]} numberOfLines={1}>{step.label}</Text>
            </View>
          ))}
          {openSteps.length === 0 && (
            <View style={s.stepRow}>
              <QuarterLoader size={11} light />
              <Text style={[s.stepText, s.stepTextActive]}>{schritte.length === 0 ? 'Frage verstehen' : 'Antwort schreiben'}</Text>
            </View>
          )}
        </View>
      )}

      {!!text && (
        <View style={{ gap: 12 }}>
          {head ? <Text style={a.head}>{nbsp(head)}</Text> : null}
          {parts.map((part, i) =>
            part.kind === 'block'
              ? (byId.has(part.id) ? <AiBlockView key={`${part.id}-${i}`} block={byId.get(part.id)!} /> : null)
              : <Body key={i} text={part.text} />,
          )}
          {running && openSteps.map(step => (
            <View key={step.id} style={s.stepRow}>
              <QuarterLoader size={11} light />
              <Text style={[s.stepText, s.stepTextActive]} numberOfLines={1}>{step.label}</Text>
            </View>
          ))}
        </View>
      )}

      {status === 'fehler' && exchange.fehler && (
        <View style={{ gap: 10 }}>
          <Text style={a.text}>{exchange.fehler.message}</Text>
          {last && !['limit', 'mail', '401', '403', '503'].includes(exchange.fehler.code) && (
            <TouchableOpacity onPress={() => onAsk(exchange.frage)} disabled={busy} hitSlop={8} accessibilityRole="button">
              <Text style={a.link}>Noch einmal versuchen</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Belege: geprüfte Zahlen und Quellen */}
      {status === 'fertig' && payload && ((check && check.gesamt > 0) || sources.length > 0) && (
        <View style={s.foot}>
          {check && check.gesamt > 0 && (
            check.offen.length === 0 ? (
              <View style={s.checkRow}>
                <Ionicons name="checkmark" size={13} color={theme.paper.secondary} />
                <Text style={s.checkText}>
                  {check.gesamt === 1 ? 'Die Zahl ist belegt' : check.gesamt === 2 ? 'Beide Zahlen belegt' : `Alle ${check.gesamt} Zahlen belegt`}
                </Text>
              </View>
            ) : (
              <View style={s.checkRow}>
                <Ionicons name="alert" size={13} color={theme.paper.secondary} />
                <Text style={s.checkText}>Nicht belegt: {check.offen.join(', ')}</Text>
              </View>
            )
          )}
          {sources.length > 0 && (
            <View style={s.sources}>
              {sources.map((q, i) => {
                const label = q.stand ? `${q.label}, ${q.stand}` : q.label;
                const url = q.url && /^https?:\/\//.test(q.url) ? q.url : null;
                return url ? (
                  <TouchableOpacity key={i} onPress={() => Linking.openURL(url)} style={s.source} accessibilityRole="link">
                    <Text style={[s.sourceText, a.link]} numberOfLines={1}>{label}</Text>
                  </TouchableOpacity>
                ) : (
                  <View key={i} style={s.source}><Text style={s.sourceText} numberOfLines={1}>{label}</Text></View>
                );
              })}
            </View>
          )}
        </View>
      )}

      {/* Anschlussfragen nur unter der letzten Antwort */}
      {last && status === 'fertig' && payload && (payload.depotNoetig || payload.fragen.length > 0) && (
        <View style={s.follow}>
          {payload.depotNoetig && (
            <TouchableOpacity style={s.followRow} onPress={onDepot} disabled={busy} activeOpacity={0.6}>
              <Text style={s.followText}>Depot einschalten und noch einmal fragen</Text>
              <Ionicons name="arrow-forward" size={13} color={theme.paper.muted} />
            </TouchableOpacity>
          )}
          {payload.fragen.map((frage, i) => (
            <TouchableOpacity key={frage} style={[s.followRow, (i > 0 || payload.depotNoetig) && s.followBorder]} onPress={() => onAsk(frage)} disabled={busy} activeOpacity={0.6}>
              <Text style={s.followText}>{frage}</Text>
              <Ionicons name="arrow-forward" size={13} color={theme.paper.muted} />
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
}

// ── Seite ────────────────────────────────────────────────────────────────

export default function AIScreen() {
  const [showDrawer, setShowDrawer] = useState(false);
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [ticker, setTicker] = useState('');
  const [quota, setQuota] = useState<AiQuota | null>(null);
  // null = noch nicht bekannt
  const [access, setAccess] = useState<boolean | null>(null);
  const [hasDepot, setHasDepot] = useState(false);
  const [depot, setDepot] = useState(false);
  /** wartet auf die Einwilligung; frage null = nur der Schalter wurde gedrückt */
  const [pending, setPending] = useState<{ frage: string | null } | null>(null);

  const scrollRef = useRef<ScrollView>(null);
  const abort = useRef<AbortController | null>(null);
  const threadRef = useRef<string | null>(null);
  const depotRef = useRef(false);

  // Die Aktienseite springt mit ?ticker=XYZ hierher
  const { ticker: tickerParam } = useLocalSearchParams<{ ticker?: string }>();
  useEffect(() => {
    if (tickerParam) setTicker(tickerParam.toUpperCase());
  }, [tickerParam]);

  useEffect(() => {
    let active = true;
    loadAiSetup().then(setup => {
      if (!active) return;
      setAccess(!!setup?.zugang);
      setQuota(setup?.quota ?? null);
      setHasDepot(!!setup?.hatDepot);
    });
    storedDepotChoice().then(choice => {
      if (!active) return;
      depotRef.current = choice === '1';
      setDepot(depotRef.current);
    });
    return () => { active = false; abort.current?.abort(); };
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollToEnd({ animated: true });
  }, [exchanges.length, pending]);

  function switchDepot(on: boolean) {
    depotRef.current = on;
    setDepot(on);
    void storeDepotChoice(on);
  }

  async function ask(frage: string, options: { ohneDepot?: boolean } = {}) {
    const text = frage.trim();
    if (!text || busy) return;
    // Depotfragen erst nach dem Einschalten stellen, sonst wäre eine Frage verbraucht
    if (!depotRef.current && !options.ohneDepot && looksLikeDepotQuestion(text)) {
      setPending({ frage: text });
      Keyboard.dismiss();
      return;
    }
    setPending(null);
    setInput('');
    Keyboard.dismiss();

    const symbol = ticker.trim().toUpperCase();
    const kontext: AiContext = { ...(symbol ? { symbol } : {}), depot: depotRef.current };
    const controller = new AbortController();
    abort.current?.abort();
    abort.current = controller;
    const id = `x${Date.now()}`;
    setExchanges(list => [...list, { id, frage: text, text: '', blocks: [], schritte: [], payload: null, status: 'laeuft' }]);
    setBusy(true);
    const patch = (fn: (x: Exchange) => Exchange) => setExchanges(list => list.map(x => (x.id === id ? fn(x) : x)));
    const fail = (code: string, message: string) => patch(x => ({ ...x, status: 'fehler', fehler: { code, message } }));

    try {
      const result = await askFinclueAi({
        frage: text,
        threadId: threadRef.current,
        kontext,
        signal: controller.signal,
        onEvent: event => {
          switch (event.type) {
            case 'start':
              setQuota(event.quota);
              break;
            case 'schritt':
              patch(x => {
                const index = x.schritte.findIndex(step => step.id === event.schritt.id);
                if (index < 0) return { ...x, schritte: [...x.schritte, event.schritt] };
                const copy = [...x.schritte];
                copy[index] = event.schritt;
                return { ...x, schritte: copy };
              });
              break;
            case 'block':
              patch(x => ({ ...x, blocks: [...x.blocks, event.block] }));
              break;
            case 'text':
              patch(x => ({ ...x, text: x.text + event.delta }));
              break;
            case 'ersetzen':
              patch(x => ({ ...x, text: event.text }));
              break;
            case 'fertig':
              threadRef.current = event.threadId;
              if (event.quota) setQuota(event.quota);
              patch(x => ({ ...x, text: event.text, payload: event.payload, blocks: event.payload.blocks, status: 'fertig' }));
              break;
            case 'fehler':
              if (event.quota) setQuota(event.quota);
              fail(event.code, event.message);
              break;
          }
        },
      });

      if (result.rejected) {
        const r = result.rejected;
        if (r.quota) setQuota(r.quota);
        if (r.status === 403 && r.code !== 'mail') {
          // Geschlossene Beta: die Seite zeigt den Hinweis statt einer Fehlermeldung
          setAccess(false);
          setExchanges(list => list.filter(x => x.id !== id));
        } else if (r.code === 'limit') {
          // Eigener Wortlaut ohne Hinweis auf einen Tarif
          const used = !!r.quota && r.quota.used >= r.quota.limit;
          fail('limit', r.premium
            ? (r.quota ? `Du hast deine ${r.quota.limit} Fragen für diesen Monat aufgebraucht.` : 'Du hast deine Fragen für diesen Monat aufgebraucht.')
            : used ? 'Du hast deine kostenlosen Fragen aufgebraucht.' : 'Die kostenlosen Fragen für heute sind vergeben. Morgen geht es weiter.');
        } else {
          fail(r.code, r.message);
        }
      } else if (result.incomplete && !controller.signal.aborted) {
        fail('abgebrochen', 'Die Verbindung wurde unterbrochen. Bitte versuche es noch einmal.');
      }
    } catch {
      if (controller.signal.aborted) patch(x => (x.status === 'laeuft' ? { ...x, text: '', status: 'fehler', fehler: { code: 'abgebrochen', message: 'Abgebrochen.' } } : x));
      else fail('verbindung', 'Keine Verbindung. Bitte versuche es noch einmal.');
    } finally {
      if (abort.current === controller) setBusy(false);
    }
  }

  function stop() {
    abort.current?.abort();
  }

  function reset() {
    abort.current?.abort();
    threadRef.current = null;
    setExchanges([]);
    setPending(null);
    setBusy(false);
  }

  async function toggleDepot() {
    if (depotRef.current) switchDepot(false);
    else if ((await storedDepotChoice()) !== null) switchDepot(true);
    else setPending(current => (current?.frage ? current : { frage: null }));
  }

  function resolvePending(choice: 'an' | 'ohne' | 'zu') {
    const current = pending;
    setPending(null);
    if (choice === 'an') switchDepot(true);
    if (current?.frage && choice !== 'zu') void ask(current.frage, { ohneDepot: choice === 'ohne' });
  }

  /** Dieselbe Frage mit Depot wiederholen, vorher gegebenenfalls einwilligen lassen */
  async function askWithDepot(frage: string) {
    if (!depotRef.current && (await storedDepotChoice()) === null) { setPending({ frage }); return; }
    if (!depotRef.current) switchDepot(true);
    void ask(frage);
  }

  const closed = access === false;
  const canSend = !!input.trim() && !busy && access === true;
  const suggestions = hasDepot ? [DEPOT_SUGGESTION, ...SUGGESTIONS.slice(0, 3)] : SUGGESTIONS;
  const quotaLine = quota
    ? `${Math.min(quota.used, quota.limit)} von ${quota.limit} Fragen${quota.period === 'monat' ? ' in diesem Monat' : ''} gestellt`
    : null;

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <SideDrawer visible={showDrawer} onClose={() => setShowDrawer(false)} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={s.topBar}>
          <DrawerButton onPress={() => setShowDrawer(true)} />
          {exchanges.length > 0 ? (
            <IconButton icon="create-outline" label="Neues Gespräch" onPress={reset} />
          ) : <View style={{ width: 38 }} />}
        </View>

        <ScrollView
          ref={scrollRef}
          style={{ flex: 1 }}
          contentContainerStyle={s.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {exchanges.length === 0 ? (
            <View>
              <Text style={s.title}>
                Frag Finclue AI.{'\n'}
                <Text style={s.titleDim}>Jede Zahl wird geprüft.</Text>
              </Text>
              <Text style={s.lead}>
                {hasDepot ? 'Dein Depot, Kurse, Bewertungen, Geschäftszahlen, Nachrichten, ETFs und Superinvestoren.' : 'Kurse, Bewertungen, Geschäftszahlen, Nachrichten, ETFs und Superinvestoren.'} Die Zahlen kommen aus den Daten von Finclue.
              </Text>

              {access === null ? (
                <LoadingBlock compact />
              ) : closed ? (
                <View style={s.noteCard}>
                  <Text style={s.noteTitle}>Noch nicht freigeschaltet</Text>
                  <Text style={s.noteText}>
                    Finclue AI wird gerade schrittweise geöffnet. Für dein Konto ist sie noch nicht verfügbar.
                  </Text>
                </View>
              ) : (
                <View style={s.prompts}>
                  {suggestions.map((frage, i) => (
                    <TouchableOpacity key={frage} style={[s.prompt, i > 0 && s.promptBorder]} onPress={() => ask(frage)} activeOpacity={0.6}>
                      <QuarterMark only={(i % 4) + 1} size={13} />
                      <Text style={s.promptText}>{frage}</Text>
                      <Ionicons name="arrow-forward" size={14} color={theme.text.muted} />
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>
          ) : (
            exchanges.map((x, i) => (
              <View key={x.id}>
                <Text style={s.question}>{x.frage}</Text>
                <AnswerSheet
                  exchange={x}
                  last={i === exchanges.length - 1}
                  busy={busy}
                  onAsk={frage => ask(frage)}
                  onDepot={() => askWithDepot(x.frage)}
                />
              </View>
            ))
          )}

          {/* Einwilligung, bevor Finclue AI das Depot liest */}
          {pending && (
            <View style={s.consent} accessibilityRole="alert">
              {pending.frage ? <Text style={s.consentQuestion}>{pending.frage}</Text> : null}
              <Text style={s.consentText}>
                <Text style={s.consentStrong}>{pending.frage ? 'Dafür muss Finclue AI dein Depot lesen. ' : 'Finclue AI dein Depot lesen lassen? '}</Text>
                Was eine Antwort davon braucht (Depotnamen, Positionen, Buchungen, Werte, deine Notizen), verarbeitet Anthropic, auch in den USA. Dein Name und deine E-Mail gehen nicht mit. Du kannst es jederzeit ausschalten.{' '}
                <Text style={s.consentLink} onPress={() => Linking.openURL(PRIVACY_URL)}>Datenschutz</Text>
              </Text>
              <View style={s.consentActions}>
                <TouchableOpacity style={s.consentYes} onPress={() => resolvePending('an')} activeOpacity={0.8}>
                  <Text style={s.consentYesText}>{pending.frage ? 'Einschalten und fragen' : 'Depot einschalten'}</Text>
                </TouchableOpacity>
                {pending.frage ? (
                  <TouchableOpacity style={s.consentBtn} onPress={() => resolvePending('ohne')} activeOpacity={0.7}>
                    <Text style={s.consentBtnText}>Ohne Depot fragen</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity style={s.consentBtn} onPress={() => resolvePending('zu')} activeOpacity={0.7}>
                  <Text style={s.consentBtnText}>Abbrechen</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </ScrollView>

        {/* Eingabe */}
        <View style={s.composer}>
          <View style={s.focusRow}>
            <Text style={s.focusLabel}>Aktie im Fokus</Text>
            <TextInput
              style={s.focusInput}
              placeholder="keine"
              placeholderTextColor={theme.text.muted}
              value={ticker}
              onChangeText={t => setTicker(t.toUpperCase().replace(/[^A-Z0-9.\-]/g, ''))}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={10}
              keyboardAppearance="dark"
              selectionColor={theme.text.primary}
              editable={!closed}
            />
            {ticker.length > 0 && (
              <TouchableOpacity onPress={() => setTicker('')} hitSlop={10} accessibilityLabel="Aktie entfernen">
                <Ionicons name="close-circle" size={16} color={theme.text.tertiary} />
              </TouchableOpacity>
            )}
            {hasDepot && !closed && (
              <TouchableOpacity
                style={[s.depotToggle, depot && s.depotToggleOn]}
                onPress={toggleDepot}
                hitSlop={6}
                accessibilityRole="switch"
                accessibilityState={{ checked: depot }}
                accessibilityLabel={depot ? 'Finclue AI darf dein Depot lesen' : 'Finclue AI kann dein Depot gerade nicht lesen'}
              >
                <View style={[s.depotDot, depot && s.depotDotOn]} />
                <Text style={[s.depotText, depot && s.depotTextOn]}>Depot</Text>
              </TouchableOpacity>
            )}
          </View>
          <View style={s.inputRow}>
            <TextInput
              style={s.input}
              placeholder={closed ? 'Noch nicht freigeschaltet' : exchanges.length > 0 ? 'Weiter fragen' : ticker ? `Frage zu ${ticker} …` : 'Stell eine Frage …'}
              placeholderTextColor={theme.text.muted}
              value={input}
              onChangeText={setInput}
              multiline
              maxLength={500}
              keyboardAppearance="dark"
              selectionColor={theme.text.primary}
              editable={!closed}
            />
            {busy ? (
              <TouchableOpacity style={s.sendBtn} onPress={stop} accessibilityLabel="Antwort abbrechen">
                <Ionicons name="stop" size={15} color={theme.text.inverse} />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[s.sendBtn, !canSend && s.sendBtnDisabled]}
                onPress={() => ask(input)}
                disabled={!canSend}
                accessibilityLabel="Frage senden"
              >
                <Ionicons name="arrow-up" size={19} color={canSend ? theme.text.inverse : theme.text.muted} />
              </TouchableOpacity>
            )}
          </View>
          <Text style={s.disclaimer}>
            {quotaLine ? `${quotaLine} · ` : ''}Finclue AI ist eine KI und keine Anlageberatung. {depot ? 'Deine Fragen und nötige Depotdaten' : 'Deine Fragen'} verarbeitet Anthropic, auch in den USA.{' '}
            <Text style={s.disclaimerLink} onPress={() => Linking.openURL(PRIVACY_URL)}>Datenschutz</Text>
          </Text>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const a = StyleSheet.create({
  head: { color: theme.paper.text, fontFamily: theme.family.display, fontSize: 18, lineHeight: 23.5, letterSpacing: -0.35 },
  text: { color: theme.paper.text, fontSize: 15, lineHeight: 22.5 },
  bold: { fontWeight: '600' },
  link: { color: theme.paper.text, textDecorationLine: 'underline' },
  heading: { color: theme.paper.text, fontSize: 15, lineHeight: 22, fontWeight: '600', marginTop: 2 },
  bulletRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  bulletDot: { width: 5, height: 5, borderRadius: 1.5, backgroundColor: theme.paper.text, marginTop: 9 },
  table: { backgroundColor: theme.paper.card, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.paper.border, padding: 12 },
});

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.bg.base },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.space.lg, paddingTop: theme.space.sm },
  scroll: { paddingHorizontal: theme.space.lg, paddingTop: 18, paddingBottom: 20 },

  title: { fontFamily: theme.family.display, fontSize: 32, lineHeight: 35, letterSpacing: -1.1, color: theme.text.primary, paddingHorizontal: 4 },
  titleDim: { color: theme.text.tertiary },
  lead: { color: theme.text.secondary, fontSize: 15, lineHeight: 22, marginTop: 14, paddingHorizontal: 4 },

  prompts: { marginTop: 22, borderRadius: 12, borderWidth: 1, borderColor: theme.border.default, backgroundColor: theme.bg.card, overflow: 'hidden' },
  prompt: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 15 },
  promptBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default },
  promptText: { flex: 1, color: theme.text.primary, fontSize: 15, lineHeight: 20 },

  noteCard: { marginTop: 22, borderRadius: 12, borderWidth: 1, borderColor: theme.border.default, backgroundColor: theme.bg.card, padding: 16 },
  noteTitle: { ...type.h3 },
  noteText: { color: theme.text.secondary, fontSize: 14, lineHeight: 20.5, marginTop: 8 },

  question: { fontFamily: theme.family.display, fontSize: 21, lineHeight: 26, letterSpacing: -0.5, color: theme.text.primary, marginTop: 14, marginBottom: 12, paddingHorizontal: 4 },
  sheet: { backgroundColor: theme.paper.bg, borderRadius: 14, padding: 16, marginBottom: 10, gap: 12 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sheetLabel: { fontSize: 11.5, color: theme.paper.secondary },

  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  stepText: { flex: 1, color: theme.paper.muted, fontSize: 13.5 },
  stepTextActive: { color: theme.paper.text },

  foot: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.paper.border, paddingTop: 12, gap: 9 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  checkText: { flex: 1, color: theme.paper.secondary, fontSize: 12.5 },
  sources: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  source: { maxWidth: '100%', borderRadius: 6, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.paper.border, paddingHorizontal: 8, paddingVertical: 4 },
  sourceText: { color: theme.paper.secondary, fontSize: 11.5 },

  follow: { borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.paper.border, backgroundColor: theme.paper.card },
  followRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 11 },
  followBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.paper.border },
  followText: { flex: 1, color: theme.paper.text, fontSize: 14, lineHeight: 19 },

  consent: { borderRadius: 12, borderWidth: 1, borderColor: theme.border.strong, backgroundColor: theme.bg.card, padding: 14, marginTop: 6, marginBottom: 6 },
  consentQuestion: { color: theme.text.primary, fontFamily: theme.family.display, fontSize: 16, letterSpacing: -0.2, marginBottom: 8 },
  consentText: { color: theme.text.secondary, fontSize: 13.5, lineHeight: 20 },
  consentStrong: { color: theme.text.primary, fontWeight: '600' },
  consentLink: { color: theme.text.primary, textDecorationLine: 'underline' },
  consentActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  consentYes: { height: 38, paddingHorizontal: 14, borderRadius: 10, backgroundColor: theme.text.primary, alignItems: 'center', justifyContent: 'center' },
  consentYesText: { color: theme.text.inverse, fontSize: 13.5, fontFamily: theme.family.display },
  consentBtn: { height: 38, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: theme.border.strong, alignItems: 'center', justifyContent: 'center' },
  consentBtnText: { color: theme.text.primary, fontSize: 13.5 },

  composer: { paddingHorizontal: theme.space.lg, paddingTop: 10, paddingBottom: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.default, backgroundColor: theme.bg.base },
  focusRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8, paddingHorizontal: 2 },
  focusLabel: { color: theme.text.tertiary, fontSize: 12 },
  focusInput: { flex: 1, color: theme.text.primary, fontSize: 13, fontFamily: theme.family.monoMedium, paddingVertical: 2 },
  depotToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 26, paddingHorizontal: 10, borderRadius: 13, borderWidth: 1, borderColor: theme.border.default },
  depotToggleOn: { borderColor: theme.border.strong, backgroundColor: theme.bg.cardElevated },
  depotDot: { width: 6, height: 6, borderRadius: 3, borderWidth: 1, borderColor: theme.text.muted },
  depotDotOn: { backgroundColor: theme.text.primary, borderColor: theme.text.primary },
  depotText: { color: theme.text.tertiary, fontSize: 12 },
  depotTextOn: { color: theme.text.primary },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: {
    flex: 1, backgroundColor: theme.bg.card, borderRadius: 12, borderWidth: 1,
    borderColor: theme.border.default, color: theme.text.primary, fontSize: 16,
    paddingHorizontal: 14, paddingTop: 11, paddingBottom: 11, maxHeight: 110, minHeight: 44,
  },
  sendBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: theme.text.primary, alignItems: 'center', justifyContent: 'center' },
  sendBtnDisabled: { backgroundColor: theme.bg.cardElevated },
  disclaimer: { color: theme.text.muted, fontSize: 11, lineHeight: 15.5, textAlign: 'center', marginTop: 8 },
  disclaimerLink: { textDecorationLine: 'underline' },
});
