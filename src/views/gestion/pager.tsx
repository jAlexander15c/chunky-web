import { useRef } from "react";

interface IGestionPagerProps {
    /** Empieza en 1. */
    page: number;
    pageCount: number;
    onChange: (page: number) => void;
}

/** Anterior / siguiente con botones grandes: se usa con el dedo en el teléfono. */
export const GestionPager = ({ page, pageCount, onChange }: IGestionPagerProps) => {
    const pager = useRef<HTMLElement>(null);
    const changePage = (next: number) => {
        const list = pager.current?.closest(".ges-main, .ges-mine") ?? pager.current?.parentElement;
        onChange(next);
        requestAnimationFrame(() => list?.scrollIntoView({ block: "start" }));
    };
    if (pageCount <= 1) return null;

    return (
        <nav ref={pager} className="ges-pager" aria-label="Páginas">
            <button
                type="button"
                className="ges-btn ges-btn--sm"
                disabled={page <= 1}
                onClick={() => changePage(page - 1)}
            >
                ‹ Anterior
            </button>
            <span>
                {page} de {pageCount}
            </span>
            <button
                type="button"
                className="ges-btn ges-btn--sm"
                disabled={page >= pageCount}
                onClick={() => changePage(page + 1)}
            >
                Siguiente ›
            </button>
        </nav>
    );
};
