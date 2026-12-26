/** "Galleta New York" -> "GN". Va en lugar de la foto cuando el producto no tiene una. */
const getInitials = (name: string) => {
    const words = name.split(/\s+/).filter((word) => word.length > 2);
    return (words.length ? words : [name]).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
};

/** La foto de un producto en una cuadrícula, siempre con la misma proporción; sin foto, sus iniciales. */
export const ProductPhoto = ({ name, url }: { name: string; url?: string | null }) =>
    url ? (
        <img className="pgrid__img" src={url} alt="" loading="lazy" />
    ) : (
        <span className="pgrid__img pgrid__img--none" aria-hidden="true">{getInitials(name)}</span>
    );
