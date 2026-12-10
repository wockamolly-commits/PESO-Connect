/** @type {import('tailwindcss').Config} */
export default {
    // hover: variants only apply on devices that can hover, so cards and
    // buttons don't stay "lifted" after a tap on phones.
    future: {
        hoverOnlyWhenSupported: true,
    },
    content: [
        "./index.html",
        "./src/**/*.{js,ts,jsx,tsx}",
    ],
    theme: {
        extend: {
            colors: {
                primary: {
                    50: '#e8eef7',
                    100: '#c5d4eb',
                    200: '#9eb7dd',
                    300: '#7699cf',
                    400: '#5882c4',
                    500: '#3a6bb9',
                    600: '#2c5a9e',
                    700: '#1e4a82',
                    800: '#153a67',
                    900: '#0c2a4d',
                },
                accent: {
                    50: '#fff9e6',
                    100: '#ffefb3',
                    200: '#ffe480',
                    300: '#ffd94d',
                    400: '#ffce1a',
                    500: '#f5c400',
                    600: '#d4a900',
                    700: '#b38f00',
                    800: '#8c7000',
                    900: '#665200',
                },
                danger: {
                    50: '#fdeaea',
                    100: '#f9c5c5',
                    200: '#f49b9b',
                    300: '#ef7171',
                    400: '#eb5252',
                    500: '#dc3545',
                    600: '#c82333',
                    700: '#a71d2a',
                    800: '#851a22',
                    900: '#63131a',
                },
                lgu: {
                    blue: '#1e4a82',
                    gold: '#f5c400',
                    red: '#dc3545',
                    dark: '#1a1a2e',
                }
            },
            fontFamily: {
                sans: ['Inter', 'system-ui', 'sans-serif'],
            },
            // Design system tokens (see DESIGN.md). Controls share one
            // radius, one focus ring and one motion curve.
            borderRadius: {
                control: '0.625rem',
            },
            boxShadow: {
                xs: '0 1px 2px 0 rgb(16 24 40 / 0.05)',
                control: '0 1px 2px 0 rgb(16 24 40 / 0.06)',
                card: '0 1px 2px 0 rgb(16 24 40 / 0.04), 0 1px 3px 0 rgb(16 24 40 / 0.06)',
                raised: '0 4px 8px -2px rgb(16 24 40 / 0.08), 0 2px 4px -2px rgb(16 24 40 / 0.04)',
                popover: '0 12px 24px -6px rgb(16 24 40 / 0.14), 0 4px 8px -4px rgb(16 24 40 / 0.06)',
                overlay: '0 24px 48px -12px rgb(16 24 40 / 0.22)',
            },
            transitionTimingFunction: {
                'out-expo': 'cubic-bezier(0.16, 1, 0.3, 1)',
                'out-quart': 'cubic-bezier(0.25, 1, 0.5, 1)',
            },
            zIndex: {
                dropdown: '60',
                modal: '100',
                popover: '110',
                toast: '120',
            },
        },
    },
    plugins: [],
}
