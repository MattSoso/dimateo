"use client";

import { useEffect, useMemo, useState } from "react";

type FieldName = "balls" | "ballWeight" | "hydration" | "proofingHours" | "saltPercent" | "manualYeast";
type DraftRecipe = Record<FieldName, string>;
type YeastType = "fresh" | "dry";
type ProofingMode = "duration" | "deadline";
type ReadyBy = { date: string; time: string };
type ProofingSchedule =
  | { hours: number; readyAt: Date; error?: never }
  | { hours?: never; readyAt?: never; error: string };

const DEFAULT_RECIPE: DraftRecipe = {
  balls: "1",
  ballWeight: "260",
  hydration: "65",
  proofingHours: "3",
  saltPercent: "2.8",
  manualYeast: "0.86",
};

// Krzywa dla drożdży świeżych zachowana z oryginalnego projektu DiMateo.
const FRESH_YEAST_CURVE = 0.0215;
const DRY_TO_FRESH_RATIO = 7 / 25;
const STORAGE_KEY = "dimateo-recipe-v1";
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const MIN_PROOFING_HOURS = 1;
const MAX_PROOFING_HOURS = 72;
const EMPTY_READY_BY: ReadyBy = { date: "", time: "" };
const parseValue = (value: string) => Number(value.replace(",", "."));
const format = (value: number, digits = 0) => new Intl.NumberFormat("pl-PL", {
  minimumFractionDigits: digits,
  maximumFractionDigits: digits,
}).format(value);
const formatTime = (date: Date) => new Intl.DateTimeFormat("pl-PL", {
  hour: "2-digit",
  minute: "2-digit",
}).format(date);

function calendarDayNumber(date: Date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
}

function formatReadyMoment(start: Date, readyAt: Date) {
  const dayOffset = calendarDayNumber(readyAt) - calendarDayNumber(start);
  const time = formatTime(readyAt);
  if (dayOffset === 0) return `dziś o ${time}`;
  if (dayOffset === 1) return `jutro o ${time}`;

  const date = new Intl.DateTimeFormat("pl-PL", {
    day: "numeric",
    month: "long",
    ...(readyAt.getFullYear() !== start.getFullYear() ? { year: "numeric" as const } : {}),
  }).format(readyAt);
  return `${date} o ${time}`;
}

function localDateTimeFields(date: Date): ReadyBy {
  const pad = (part: number) => String(part).padStart(2, "0");
  return {
    date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    time: `${pad(date.getHours())}:${pad(date.getMinutes())}`,
  };
}

function getProofingSchedule(duration: string, readyBy: ReadyBy | null, now: Date): ProofingSchedule {
  if (!readyBy) {
    const hours = duration.trim() ? parseValue(duration) : NaN;
    if (!Number.isFinite(hours)) return { error: "Podaj czas wyrastania." };
    if (hours < MIN_PROOFING_HOURS || hours > MAX_PROOFING_HOURS) {
      return { error: "Czas powinien wynosić od 1 do 72 godzin." };
    }
    return { hours, readyAt: new Date(now.getTime() + hours * HOUR_MS) };
  }

  if (!readyBy.date || !readyBy.time) return { error: "Podaj datę i godzinę pieczenia." };

  const readyAt = new Date(`${readyBy.date}T${readyBy.time}`);
  const localFields = localDateTimeFields(readyAt);
  if (!Number.isFinite(readyAt.getTime()) || localFields.date !== readyBy.date || localFields.time !== readyBy.time) {
    return { error: "Wybierz prawidłową datę i godzinę w lokalnym czasie." };
  }

  const start = Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS;
  const hours = (readyAt.getTime() - start) / HOUR_MS;
  if (hours <= 0) return { error: "Wybierz termin w przyszłości." };
  if (hours < MIN_PROOFING_HOURS || hours > MAX_PROOFING_HOURS) {
    return { error: "Wybierz termin od 1 do 72 godzin od teraz." };
  }
  return { hours, readyAt };
}

function formatProofingDuration(hours: number) {
  const minutes = Math.round(hours * 60);
  const wholeHours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return remainingMinutes ? `${wholeHours} godz. ${remainingMinutes} min` : `${wholeHours} godz.`;
}

function validate(recipe: DraftRecipe, autoYeast: boolean) {
  const errors: Partial<Record<FieldName, string>> = {};
  const balls = parseValue(recipe.balls);
  const ballWeight = parseValue(recipe.ballWeight);
  const hydration = parseValue(recipe.hydration);
  const saltPercent = parseValue(recipe.saltPercent);
  const manualYeast = parseValue(recipe.manualYeast);

  if (!Number.isFinite(balls) || !Number.isInteger(balls)) errors.balls = "Podaj pełną liczbę pizz.";
  else if (balls < 1 || balls > 30) errors.balls = "Wybierz od 1 do 30 pizz.";

  if (!Number.isFinite(ballWeight)) errors.ballWeight = "Podaj wagę jednej kulki.";
  else if (ballWeight < 100 || ballWeight > 500) errors.ballWeight = "Waga powinna wynosić od 100 do 500 g.";

  if (!Number.isFinite(hydration)) errors.hydration = "Podaj poziom hydracji.";
  else if (hydration < 45 || hydration > 90) errors.hydration = "Hydracja powinna wynosić od 45 do 90%.";

  if (!Number.isFinite(saltPercent)) errors.saltPercent = "Podaj ilość soli.";
  else if (saltPercent < 0 || saltPercent > 5) errors.saltPercent = "Sól powinna wynosić od 0 do 5%.";

  if (!autoYeast) {
    if (!Number.isFinite(manualYeast)) errors.manualYeast = "Podaj ilość drożdży.";
    else if (manualYeast < 0 || manualYeast > 30) errors.manualYeast = "Podaj od 0 do 30 g drożdży.";
    else if (Number.isFinite(balls) && Number.isFinite(ballWeight) && manualYeast >= balls * ballWeight) {
      errors.manualYeast = "Drożdże muszą ważyć mniej niż całe ciasto.";
    }
  }
  return errors;
}

function calculateRecipe(recipe: DraftRecipe, proofingHours: number, autoYeast: boolean, yeastType: YeastType) {
  const balls = parseValue(recipe.balls);
  const ballWeight = parseValue(recipe.ballWeight);
  const hydration = parseValue(recipe.hydration) / 100;
  const saltRatio = parseValue(recipe.saltPercent) / 100;
  const manualYeast = parseValue(recipe.manualYeast);
  const targetWeight = balls * ballWeight;

  if (autoYeast) {
    const freshYeastRatio = FRESH_YEAST_CURVE / Math.pow(proofingHours, 1.25);
    const yeastRatio = yeastType === "dry" ? freshYeastRatio * DRY_TO_FRESH_RATIO : freshYeastRatio;
    const flour = targetWeight / (1 + hydration + saltRatio + yeastRatio);
    return {
      flour,
      water: flour * hydration,
      salt: flour * saltRatio,
      yeast: flour * yeastRatio,
      total: targetWeight,
      perBall: ballWeight,
      yeastPercent: yeastRatio * 100,
    };
  }

  const flour = (targetWeight - manualYeast) / (1 + hydration + saltRatio);
  return {
    flour,
    water: flour * hydration,
    salt: flour * saltRatio,
    yeast: manualYeast,
    total: targetWeight,
    perBall: ballWeight,
    yeastPercent: flour > 0 ? (manualYeast / flour) * 100 : 0,
  };
}

function NumberField({ id, label, value, unit, hint, error, min, max, step = "1", onChange }: {
  id: FieldName;
  label: string;
  value: string;
  unit: string;
  hint?: string;
  error?: string;
  min: number;
  max: number;
  step?: string;
  onChange: (value: string) => void;
}) {
  const descriptionId = `${id}-${error ? "error" : "hint"}`;
  return (
    <div className={`field ${error ? "field--invalid" : ""}`}>
      <label htmlFor={id}>{label}</label>
      <div className="field__control">
        <input id={id} name={id} type="number" inputMode="decimal" value={value} min={min} max={max} step={step}
          aria-invalid={Boolean(error)} aria-describedby={descriptionId} onChange={(event) => onChange(event.target.value)} />
        <span>{unit}</span>
      </div>
      <p id={descriptionId} className={error ? "field__error" : "field__hint"}>{error ?? hint}</p>
    </div>
  );
}

function IngredientRow({ symbol, name, detail, value }: { symbol: string; name: string; detail: string; value: string }) {
  return (
    <li className="ingredient">
      <span className="ingredient__symbol" aria-hidden="true">{symbol}</span>
      <span className="ingredient__name"><strong>{name}</strong><small>{detail}</small></span>
      <strong className="ingredient__value">{value}</strong>
    </li>
  );
}

function PizzaLogo({ className = "" }: { className?: string }) {
  const pepperoni = [
    [22, 18], [22, 30], [22, 42], [22, 54], [22, 66],
    [34, 18], [47, 22], [55, 32], [57, 45], [52, 57], [42, 65], [33, 66],
  ];

  return (
    <svg className={className} viewBox="0 0 80 80" role="img" aria-label="Pizza z pepperoni w kształcie litery D">
      <defs>
        <linearGradient id="cheese" x1="12" y1="8" x2="68" y2="72" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFD66B" />
          <stop offset="1" stopColor="#F6A938" />
        </linearGradient>
        <filter id="pizza-shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="3" stdDeviation="3" floodColor="#1F2937" floodOpacity=".22" />
        </filter>
      </defs>
      <circle cx="40" cy="40" r="35" fill="#D77C24" filter="url(#pizza-shadow)" />
      <circle cx="40" cy="40" r="30.5" fill="url(#cheese)" stroke="#FFE9A8" strokeWidth="1.5" />
      <path d="M18 45c8-5 12 1 19-3 8-5 12 3 24-2" fill="none" stroke="#FFF1BB" strokeWidth="2" strokeLinecap="round" opacity=".7" />
      {pepperoni.map(([cx, cy], index) => (
        <g key={`${cx}-${cy}`}>
          <circle cx={cx} cy={cy} r="4.8" fill="#E8483A" stroke="#B92D2C" strokeWidth="1" />
          <circle cx={cx - 1.4} cy={cy - 1.2} r=".8" fill="#FF8C65" opacity=".85" />
          {index % 2 === 0 && <circle cx={cx + 1.5} cy={cy + 1.2} r=".55" fill="#9D2425" opacity=".75" />}
        </g>
      ))}
    </svg>
  );
}

function pizzaWord(count: number) {
  if (count === 1) return "pizza";
  const lastTwo = count % 100;
  const last = count % 10;
  if (last >= 2 && last <= 4 && !(lastTwo >= 12 && lastTwo <= 14)) return "pizze";
  return "pizz";
}

export default function Home() {
  const [recipe, setRecipe] = useState<DraftRecipe>(DEFAULT_RECIPE);
  const [autoYeast, setAutoYeast] = useState(true);
  const [yeastType, setYeastType] = useState<YeastType>("fresh");
  const [proofingMode, setProofingMode] = useState<ProofingMode>("duration");
  const [readyBy, setReadyBy] = useState<ReadyBy>(EMPTY_READY_BY);
  const [storageReady, setStorageReady] = useState(false);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "error">("idle");
  const [currentTime, setCurrentTime] = useState(() => new Date());

  useEffect(() => {
    let savedRecipe: DraftRecipe | null = null;
    let savedAutoYeast: boolean | null = null;
    let savedYeastType: YeastType | null = null;
    let savedProofingMode: ProofingMode = "duration";
    let savedReadyBy: ReadyBy | null = null;
    try {
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null") as {
        recipe?: Partial<DraftRecipe>;
        autoYeast?: boolean;
        yeastType?: YeastType;
        proofingMode?: ProofingMode;
        readyBy?: ReadyBy;
      } | null;
      const fields = Object.keys(DEFAULT_RECIPE) as FieldName[];
      if (saved?.recipe && fields.every((field) => typeof saved.recipe?.[field] === "string")) {
        savedRecipe = saved.recipe as DraftRecipe;
      }
      if (typeof saved?.autoYeast === "boolean") savedAutoYeast = saved.autoYeast;
      if (saved?.yeastType === "fresh" || saved?.yeastType === "dry") savedYeastType = saved.yeastType;
      if (typeof saved?.readyBy?.date === "string" && typeof saved.readyBy.time === "string") {
        savedReadyBy = saved.readyBy;
        if (saved.proofingMode === "deadline") savedProofingMode = "deadline";
      }
    } catch {
      window.localStorage.removeItem(STORAGE_KEY);
    }

    const timer = window.setTimeout(() => {
      if (savedRecipe) setRecipe(savedRecipe);
      if (savedAutoYeast !== null) setAutoYeast(savedAutoYeast);
      if (savedYeastType) setYeastType(savedYeastType);
      if (savedReadyBy) setReadyBy(savedReadyBy);
      setProofingMode(savedProofingMode);
      setStorageReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!storageReady) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ recipe, autoYeast, yeastType, proofingMode, readyBy }));
  }, [recipe, autoYeast, yeastType, proofingMode, readyBy, storageReady]);

  useEffect(() => {
    const refreshTime = () => setCurrentTime(new Date());
    const timer = window.setInterval(refreshTime, 15_000);
    window.addEventListener("focus", refreshTime);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshTime);
    };
  }, []);

  const useDeadline = proofingMode === "deadline";
  const { hours: proofingHours, readyAt, error: proofingError } = getProofingSchedule(
    recipe.proofingHours,
    useDeadline ? readyBy : null,
    currentTime,
  );
  const readyTimeLabel = readyAt ? formatReadyMoment(currentTime, readyAt) : null;
  const errors = useMemo(() => validate(recipe, autoYeast), [recipe, autoYeast]);
  const isValid = Object.keys(errors).length === 0;
  const result = useMemo(
    () => isValid && proofingHours !== undefined ? calculateRecipe(recipe, proofingHours, autoYeast, yeastType) : null,
    [recipe, proofingHours, autoYeast, yeastType, isValid],
  );

  const updateField = (field: FieldName, value: string) => {
    if (field === "proofingHours") setCurrentTime(new Date());
    setRecipe((current) => ({ ...current, [field]: value }));
  };
  const changeBalls = (direction: number) => {
    const current = parseValue(recipe.balls);
    const next = Math.min(30, Math.max(1, (Number.isFinite(current) ? current : 1) + direction));
    updateField("balls", String(next));
  };
  const hydration = parseValue(recipe.hydration);
  const balls = parseValue(recipe.balls);

  const changeProofingMode = (mode: ProofingMode) => {
    const now = new Date();
    if (mode === "deadline" && !readyBy.date && !readyBy.time) {
      const { readyAt: suggested } = getProofingSchedule(recipe.proofingHours, null, now);
      setReadyBy(localDateTimeFields(suggested ?? new Date(now.getTime() + parseValue(DEFAULT_RECIPE.proofingHours) * HOUR_MS)));
    }
    setCurrentTime(now);
    setProofingMode(mode);
  };

  const updateReadyBy = (field: keyof ReadyBy, value: string) => {
    setCurrentTime(new Date());
    setReadyBy((current) => ({ ...current, [field]: value }));
  };

  const changeYeastType = (nextType: YeastType) => {
    if (nextType === yeastType) return;
    const currentAmount = parseValue(recipe.manualYeast);
    if (Number.isFinite(currentAmount)) {
      const convertedAmount = nextType === "dry"
        ? currentAmount * DRY_TO_FRESH_RATIO
        : currentAmount / DRY_TO_FRESH_RATIO;
      updateField("manualYeast", String(Number(convertedAmount.toFixed(2))));
    }
    setYeastType(nextType);
  };

  const restoreDefaults = () => {
    setRecipe(DEFAULT_RECIPE);
    setAutoYeast(true);
    setYeastType("fresh");
    setProofingMode("duration");
    setReadyBy(EMPTY_READY_BY);
    setCurrentTime(new Date());
    setCopyStatus("idle");
  };

  const copyRecipe = async () => {
    if (!result || proofingHours === undefined || !readyAt) return;
    const copyReadyTime = useDeadline ? new Intl.DateTimeFormat("pl-PL", {
      dateStyle: "long",
      timeStyle: "short",
    }).format(readyAt) : formatReadyMoment(currentTime, readyAt);
    const text = [
      `DiMateo — ${recipe.balls} ${pizzaWord(balls)} po ${format(result.perBall)} g`,
      `Mąka: ${format(result.flour)} g`,
      `Woda: ${format(result.water)} g (${format(parseValue(recipe.hydration), 1)}%)`,
      `Sól: ${format(result.salt, 1)} g (${format(parseValue(recipe.saltPercent), 1)}%)`,
      `Drożdże ${yeastType === "fresh" ? "świeże" : "suche"}: ${format(result.yeast, 2)} g`,
      `Wyrastanie: ${useDeadline ? formatProofingDuration(proofingHours) : `${format(proofingHours, 1)} h`}`,
      `Gotowe: ${copyReadyTime}`,
    ].join("\n");

    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus("copied");
      window.setTimeout(() => setCopyStatus("idle"), 2400);
    } catch {
      setCopyStatus("error");
    }
  };

  return (
    <main>
      <header className="site-header">
        <a className="brand" href="#calculator" aria-label="DiMateo — przejdź do kalkulatora">
          <PizzaLogo className="brand__mark" />
          <span><strong>DiMateo</strong><small>kalkulator ciasta na pizzę</small></span>
        </a>
        <span className="privacy-badge"><i /> Ustawienia zapisane lokalnie</span>
      </header>

      <section className="intro" aria-labelledby="page-title">
        <p className="eyebrow">Pizza zaczyna się od dobrych proporcji</p>
        <h1 id="page-title">Twoje ciasto.<br />Policzone co do grama.</h1>
        <p className="intro__copy">Ustaw liczbę pizz, wagę kulek i czas. DiMateo od razu przeliczy cały przepis.</p>
      </section>

      <section id="calculator" className="calculator" aria-label="Kalkulator ciasta na pizzę">
        <div className="calculator__form">
          <div className="section-heading"><span>01</span><div><p>Ile pizzy przygotowujesz?</p><h2>Porcje</h2></div></div>
          <div className="portion-grid">
            <div className={`field ${errors.balls ? "field--invalid" : ""}`}>
              <label htmlFor="balls">Liczba pizz</label>
              <div className="stepper">
                <button type="button" onClick={() => changeBalls(-1)} aria-label="Zmniejsz liczbę pizz">−</button>
                <input id="balls" name="balls" type="number" inputMode="numeric" min="1" max="30" step="1"
                  value={recipe.balls} aria-invalid={Boolean(errors.balls)} aria-describedby="balls-message"
                  onChange={(event) => updateField("balls", event.target.value)} />
                <button type="button" onClick={() => changeBalls(1)} aria-label="Zwiększ liczbę pizz">+</button>
              </div>
              <p id="balls-message" className={errors.balls ? "field__error" : "field__hint"}>{errors.balls ?? "Od 1 do 30 sztuk"}</p>
            </div>
            <NumberField id="ballWeight" label="Waga jednej kulki" value={recipe.ballWeight} unit="g" hint="Najczęściej 230–280 g"
              error={errors.ballWeight} min={100} max={500} onChange={(value) => updateField("ballWeight", value)} />
          </div>

          <div className="divider" />
          <div className="section-heading"><span>02</span><div><p>Dopasuj charakter ciasta</p><h2>Parametry</h2></div></div>

          <div className="parameter-block">
            <div className="range-heading">
              <div><label htmlFor="hydration-range">Hydracja</label><small>Więcej wody oznacza lżejsze, ale trudniejsze ciasto.</small></div>
              <div className={`compact-input ${errors.hydration ? "compact-input--invalid" : ""}`}>
                <input id="hydration" aria-label="Hydracja w procentach" type="number" inputMode="decimal" min="45" max="90" step="0.1"
                  value={recipe.hydration} aria-invalid={Boolean(errors.hydration)} onChange={(event) => updateField("hydration", event.target.value)} />
                <span>%</span>
              </div>
            </div>
            <input id="hydration-range" className="range" type="range" min="45" max="90" step="0.5"
              value={Number.isFinite(hydration) ? hydration : 65} aria-describedby="hydration-message"
              onChange={(event) => updateField("hydration", event.target.value)} />
            <div className="range-scale"><span>45% zwarte</span><span>90% lekkie</span></div>
            <p id="hydration-message" className={errors.hydration ? "field__error" : "sr-only"}>{errors.hydration}</p>
          </div>

          <div className="parameter-block">
            <div className="presets proofing-mode" role="group" aria-label="Planowanie wyrastania">
              <button type="button" className={useDeadline ? "" : "is-active"} aria-pressed={!useDeadline}
                onClick={() => changeProofingMode("duration")}>Czas wyrastania</button>
              <button type="button" className={useDeadline ? "is-active" : ""} aria-pressed={useDeadline}
                onClick={() => changeProofingMode("deadline")}>Gotowe na</button>
            </div>
            {useDeadline ? (
              <div className={`ready-by-fields ${proofingError ? "field--invalid" : ""}`}>
                <div className="field">
                  <label htmlFor="ready-date">Data pieczenia</label>
                  <div className="field__control">
                    <input id="ready-date" type="date" value={readyBy.date} aria-invalid={Boolean(proofingError)}
                      aria-describedby="proofing-message" onChange={(event) => updateReadyBy("date", event.target.value)} />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="ready-time">Godzina pieczenia</label>
                  <div className="field__control">
                    <input id="ready-time" type="time" value={readyBy.time} aria-invalid={Boolean(proofingError)}
                      aria-describedby="proofing-message" onChange={(event) => updateReadyBy("time", event.target.value)} />
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div className="range-heading">
                  <div>
                    <label htmlFor="proofingHours">Liczba godzin</label>
                    {autoYeast && <small>Automatycznie dopasujemy ilość drożdży.</small>}
                  </div>
                  <div className={`compact-input ${proofingError ? "compact-input--invalid" : ""}`}>
                    <input id="proofingHours" type="number" inputMode="decimal" min={MIN_PROOFING_HOURS} max={MAX_PROOFING_HOURS} step="0.5"
                      value={recipe.proofingHours} aria-invalid={Boolean(proofingError)} aria-describedby="proofing-message"
                      onChange={(event) => updateField("proofingHours", event.target.value)} />
                    <span>h</span>
                  </div>
                </div>
                <div className="presets" role="group" aria-label="Szybki wybór czasu wyrastania">
                  {[3, 8, 24, 48].map((hours) => (
                    <button type="button" key={hours} className={proofingHours === hours ? "is-active" : ""}
                      aria-pressed={proofingHours === hours} onClick={() => updateField("proofingHours", String(hours))}>{hours} h</button>
                  ))}
                </div>
              </>
            )}
            <p id="proofing-message" className={proofingError ? "field__error" : "sr-only"} aria-live="polite">
              {proofingError}
            </p>
            {readyTimeLabel && proofingHours !== undefined && (
              <div className="ready-time" aria-live="polite">
                <span className="ready-time__clock" aria-hidden="true" />
                <p>
                  <small>{useDeadline ? "Czas wyrastania, jeśli zaczynasz teraz" : "Jeśli zaczynasz teraz"}</small>
                  <strong>{useDeadline ? formatProofingDuration(proofingHours) : `Ciasto będzie gotowe ${readyTimeLabel}`}</strong>
                </p>
              </div>
            )}
          </div>

          <div className="two-fields">
            <NumberField id="saltPercent" label="Sól" value={recipe.saltPercent} unit="%" hint="Procent względem mąki"
              error={errors.saltPercent} min={0} max={5} step="0.1" onChange={(value) => updateField("saltPercent", value)} />
            <div className="yeast-setting">
              <div className="yeast-type">
                <strong id="yeast-type-label">Rodzaj drożdży</strong>
                <div className={`yeast-type__toggle ${yeastType === "dry" ? "is-dry" : ""}`} role="group" aria-labelledby="yeast-type-label">
                  <button type="button" className={yeastType === "fresh" ? "is-active" : ""}
                    aria-pressed={yeastType === "fresh"} onClick={() => changeYeastType("fresh")}>Świeże</button>
                  <button type="button" className={yeastType === "dry" ? "is-active" : ""}
                    aria-pressed={yeastType === "dry"} onClick={() => changeYeastType("dry")}>Suche</button>
                </div>
                <small>7 g suchych = 25 g świeżych</small>
              </div>
              <div className="yeast-divider" />
              <div className="toggle-row">
                <div><strong>Drożdże automatycznie</strong><small>Według czasu wyrastania</small></div>
                <button type="button" role="switch" aria-checked={autoYeast} className={`switch ${autoYeast ? "is-on" : ""}`}
                  onClick={() => setAutoYeast((current) => !current)}><span /></button>
              </div>
              {!autoYeast && <NumberField id="manualYeast" label="Własna ilość drożdży" value={recipe.manualYeast} unit="g"
                error={errors.manualYeast} min={0} max={30} step="0.01" onChange={(value) => updateField("manualYeast", value)} />}
            </div>
          </div>
        </div>

        <aside className="result-card" aria-live="polite">
          <div className="result-card__top">
            <p>Twój przepis</p>
            <button
              type="button"
              onClick={restoreDefaults}
              title="Przywróć: hydracja 65%, sól 2,8%, 1 pizza po 260 g i 3 godziny wyrastania"
            >
              Przywróć domyślne
            </button>
          </div>
          {!result ? (
            <div className="result-empty" role="alert"><span>!</span><h2>Sprawdź wprowadzone dane</h2><p>Popraw oznaczone pola, aby zobaczyć dokładny przepis.</p></div>
          ) : (
            <>
              <div className="result-total"><span>Łącznie</span><strong>{format(result.total)} <small>g</small></strong>
                <p>{recipe.balls} {pizzaWord(balls)} × {format(result.perBall)} g</p></div>
              <ul className="ingredients">
                <IngredientRow symbol="M" name="Mąka" detail="100%" value={`${format(result.flour)} g`} />
                <IngredientRow symbol="W" name="Woda" detail={`${format(parseValue(recipe.hydration), 1)}%`} value={`${format(result.water)} g`} />
                <IngredientRow symbol="S" name="Sól" detail={`${format(parseValue(recipe.saltPercent), 1)}%`} value={`${format(result.salt, 1)} g`} />
                <IngredientRow symbol="D" name={`Drożdże ${yeastType === "fresh" ? "świeże" : "suche"}`}
                  detail={`${format(result.yeastPercent, 2)}%`} value={`${format(result.yeast, 2)} g`} />
              </ul>
              <div className="recipe-note"><span aria-hidden="true">✦</span><p><strong>Wskazówka DiMateo</strong>
                {proofingHours !== undefined && proofingHours >= 24 ? "Długi czas wyrastania — zaplanuj chłodną fermentację i wyjmij ciasto wcześniej."
                  : hydration >= 70 ? "To dość mokre ciasto. Pomogą zwilżone dłonie i delikatne składanie."
                    : "Proporcje są wygodne do pracy w domu. Daj kulkom odpocząć przed formowaniem."}</p></div>
              <button className="copy-button" type="button" onClick={copyRecipe}>
                <span aria-hidden="true">{copyStatus === "copied" ? "✓" : "⧉"}</span>
                {copyStatus === "copied" ? "Przepis skopiowany" : copyStatus === "error" ? "Nie udało się skopiować" : "Kopiuj przepis"}
              </button>
            </>
          )}
        </aside>
      </section>

      <footer><strong>DiMateo</strong><span>Precyzyjne proporcje. Lepsza pizza.</span></footer>
    </main>
  );
}
