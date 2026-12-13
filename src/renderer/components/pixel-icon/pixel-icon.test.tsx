// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PixelIcon } from './pixel-icon';

const size = (container: HTMLElement) => {
    const svg = container.querySelector('svg');
    return [svg?.getAttribute('width'), svg?.getAttribute('height')];
};

describe('PixelIcon', () => {
    it('draws each art pixel at the given scale', () => {
        const { container } = render(<PixelIcon name="gameBoy" scale={2} />);

        expect(size(container)).toEqual(['24', '32']);
    });

    it('draws double-density art with pixels half the size', () => {
        const { container } = render(
            <PixelIcon name="playStation" scale={2} />
        );

        // 32x24 art takes the space of a 16x12 icon
        expect(size(container)).toEqual(['32', '24']);
    });
});
