import { Activity, createContext, useContext, useEffect, useRef, useState } from "react";
import type { ComponentProps, ReactNode } from "react";

import { useMediaQuery } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { Drawer, DrawerClose, DrawerContent, DrawerTitle } from "./ui/drawer";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "./ui/sheet";

import "./responsive-sheet.css";

const SheetModeContext = createContext(false);
const focusOrigins = new WeakMap<Element, HTMLElement>();

interface IResponsiveSheetProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    className?: string;
    keepMounted?: boolean;
    children: ReactNode;
}

/** Cajón inferior con arrastre en móvil; lateral desde 768 px, con foco y scroll modal. */
export const ResponsiveSheet = ({ open, onOpenChange, className, keepMounted = false, children }: IResponsiveSheetProps) => {
    const isDesktop = useMediaQuery("(min-width: 768px)");
    const [isSheet, setIsSheet] = useState(!keepMounted && isDesktop);
    const returnFocus = useRef<HTMLElement | null>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    const [isVisible, setIsVisible] = useState(open);
    if (open && !isVisible) setIsVisible(true);
    useEffect(() => {
        if (open || !isVisible) return;
        const timeout = window.setTimeout(() => setIsVisible(false), 400);
        return () => window.clearTimeout(timeout);
    }, [open, isVisible]);
    // El carrito conserva Vaul/Radix en ambos tamaños para no reconectar Yappy al girar el teléfono.
    if (!keepMounted && !open && isSheet !== isDesktop) setIsSheet(isDesktop);

    const contentProps = {
        ref: contentRef,
        forceMount: keepMounted ? true as const : undefined,
        className: cn("responsive-sheet", className),
        overlayClassName: "responsive-sheet-overlay",
        "aria-describedby": undefined,
        onInteractOutside: (event: Event) => {
            // El checkout persistente usa un portal: cuenta como interior por su DOM, aunque cambie su padre React.
            if (event.target instanceof Node && contentRef.current?.contains(event.target)) event.preventDefault();
        },
        onOpenAutoFocus: (event: Event) => {
            const activeElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            const activeDialog = activeElement?.closest('[role="dialog"]');
            returnFocus.current = activeDialog ? focusOrigins.get(activeDialog) ?? activeElement : activeElement;
            if (event.target instanceof HTMLElement && returnFocus.current) {
                focusOrigins.set(event.target, returnFocus.current);
            }
        },
        onCloseAutoFocus: (event: Event) => {
            event.preventDefault();
            // Combo/producto/pasta pueden abrir el carrito en el mismo clic: su foco tiene prioridad.
            if (!document.querySelector('[role="dialog"][data-state="open"]') && returnFocus.current?.isConnected) {
                returnFocus.current.focus({ preventScroll: true });
            }
        },
    };

    return (
        <SheetModeContext value={isSheet}>
            <Activity mode={!keepMounted || isVisible ? "visible" : "hidden"}>
            {isSheet ? (
                <Sheet open={open} onOpenChange={onOpenChange}>
                    <SheetContent {...contentProps} side={isDesktop ? "right" : "bottom"} showCloseButton={false}>
                        {children}
                    </SheetContent>
                </Sheet>
            ) : (
                <Drawer open={open} onOpenChange={onOpenChange} direction={isDesktop ? "right" : "bottom"} handleOnly={isDesktop} autoFocus shouldScaleBackground={false}>
                    <DrawerContent {...contentProps} showHandle={false}>
                        {children}
                    </DrawerContent>
                </Drawer>
            )}
            </Activity>
        </SheetModeContext>
    );
};

export const ResponsiveSheetTitle = (props: ComponentProps<typeof SheetTitle>) => {
    const isSheet = useContext(SheetModeContext);
    return isSheet ? <SheetTitle {...props} /> : <DrawerTitle {...props} />;
};

export const ResponsiveSheetClose = (props: ComponentProps<typeof SheetClose>) => {
    const isSheet = useContext(SheetModeContext);
    return isSheet ? <SheetClose {...props} /> : <DrawerClose {...props} />;
};

export const ResponsiveSheetBody = ({ className, ...props }: ComponentProps<"div">) => (
    <div className={cn("responsive-sheet__body", className)} {...props} />
);
