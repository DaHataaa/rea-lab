import { Focus, Maximize2, Minus, Plus } from "lucide-react";
import { useI18n } from "./i18n";

interface ZoomPanelProps {
  zoomPercent: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
  onFit?: () => void;
  onFocus?: () => void;
  focusDisabled?: boolean;
  ariaLabel: string;
  hint?: string;
  fitTitle?: string;
  focusTitle?: string;
  className?: string;
}

/**
 * Shared vertical zoom control used by every visualization surface: Model
 * Graph, State Space and all Time Lab charts.  Keeps the interaction language
 * consistent: + / readout(reset) / − / fit / optional focus.
 */
export function ZoomPanel({
  zoomPercent,
  onZoomIn,
  onZoomOut,
  onReset,
  onFit,
  onFocus,
  focusDisabled = false,
  ariaLabel,
  hint,
  fitTitle,
  focusTitle,
  className,
}: ZoomPanelProps) {
  const { t } = useI18n();
  return (
    <div
      className={`graph-controls state-zoom-panel ${className ?? ""}`.trim()}
      role="group"
      aria-label={ariaLabel}
      title={hint}
    >
      <button
        type="button"
        className="graph-ctl"
        onClick={onZoomIn}
        title={t("Приблизить")}
      >
        <Plus size={14} />
      </button>
      <button
        type="button"
        className="graph-ctl zoom-readout"
        onClick={onReset}
        title={t("Сбросить масштаб (100%)")}
      >
        {Math.max(1, Math.round(zoomPercent))}%
      </button>
      <button
        type="button"
        className="graph-ctl"
        onClick={onZoomOut}
        title={t("Отдалить")}
      >
        <Minus size={14} />
      </button>
      {(onFit || onFocus) && <span className="zoom-sep" />}
      {onFit && (
        <button
          type="button"
          className="graph-ctl"
          onClick={onFit}
          title={fitTitle ?? t("Вписать граф в панель")}
        >
          <Maximize2 size={13} />
        </button>
      )}
      {onFocus && (
        <button
          type="button"
          className="graph-ctl"
          onClick={onFocus}
          disabled={focusDisabled}
          title={focusTitle ?? t("Центрировать выбранное состояние")}
        >
          <Focus size={13} />
        </button>
      )}
    </div>
  );
}
