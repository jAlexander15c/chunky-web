/* ============ Piezas de filtro ============ */

interface IFilterChipsProps<T extends string | number> {
    label: string;
    options: { id: T; label: string; count?: number }[];
    value: T;
    onChange: (value: T) => void;
}

export const FilterChips = <T extends string | number>({ label, options, value, onChange }: IFilterChipsProps<T>) => (
    <div className="adm-filter" role="group" aria-label={label}>
        <span className="adm-filter__label">{label}</span>
        {options.map((option) => (
            <button
                key={option.id}
                type="button"
                className="adm-chip"
                aria-pressed={value === option.id}
                onClick={() => onChange(option.id)}
            >
                {option.label}
                {option.count !== undefined ? <span className="adm-chip__count">{option.count}</span> : null}
            </button>
        ))}
    </div>
);

export const SearchInput = ({ id, label, value, onChange, placeholder }: {
    id: string;
    label: string;
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
}) => (
    <>
        <label htmlFor={id} className="adm-sr-only">{label}</label>
        <input
            id={id}
            className="adm-search"
            type="search"
            value={value}
            placeholder={placeholder}
            autoComplete="off"
            onChange={(event) => onChange(event.target.value)}
        />
    </>
);
