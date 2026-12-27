import { useState } from "react";

import { AdminHomeSlides } from "./admin-home-slides";
import { AdminQuoteGallery } from "./admin-quote-gallery";
import { SectionTabs } from "./admin/section-tabs";
import type { ISectionTab } from "./admin/use-section-tab";

type SiteTab = "inicio" | "cotizador";

const SITE_TABS: ISectionTab<SiteTab>[] = [
    { id: "inicio", label: "Inicio" },
    { id: "cotizador", label: "Cotizador" },
];

/** /admin › Administrar › Portada y galería: el carrusel del inicio y la galería del cotizador. */
export const AdminSite = ({ token, onSessionExpired }: { token: string; onSessionExpired: () => void }) => {
    const [tab, setTab] = useState<SiteTab>("inicio");

    return (
        <>
            <SectionTabs label="Qué parte de la web" tabs={SITE_TABS} value={tab} onChange={setTab} />

            {tab === "inicio" ? (
                <AdminHomeSlides token={token} onSessionExpired={onSessionExpired} />
            ) : (
                <AdminQuoteGallery token={token} onSessionExpired={onSessionExpired} />
            )}
        </>
    );
};
