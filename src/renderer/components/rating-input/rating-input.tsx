import { PixelIcon } from '@components/pixel-icon/pixel-icon';
import { MAX_RATING } from '@shared/edit';

import styles from './rating-input.module.css';

type RatingInputProps = {
    rating: number;
    /** Called with 0 to clear the rating */
    onChange: (rating: number) => void;
    labelledBy: string;
};

/** Picks the current star again to clear the rating */
export const nextRating = (current: number, picked: number) =>
    picked === current ? 0 : picked;

/** Five star buttons; ← and → are handled by the dialog that holds it */
export const RatingInput = ({
    rating,
    onChange,
    labelledBy,
}: RatingInputProps) => (
    <div
        className={styles.stars}
        role="radiogroup"
        aria-labelledby={labelledBy}
    >
        {Array.from({ length: MAX_RATING }, (_, index) => {
            const stars = index + 1;
            return (
                <button
                    key={stars}
                    type="button"
                    className={styles.star}
                    role="radio"
                    aria-checked={stars === rating}
                    aria-label={stars === 1 ? '1 star' : `${stars} stars`}
                    onClick={() => onChange(nextRating(rating, stars))}
                >
                    <PixelIcon
                        name={stars <= rating ? 'star' : 'starEmpty'}
                        scale={3}
                    />
                </button>
            );
        })}
    </div>
);
