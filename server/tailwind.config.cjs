const path = require('path');

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [path.join(__dirname, '../public/index.html')],
  theme: {
    extend: {
      colors: {
        cream: '#F7F5F0',
        card: '#FFFDF9',
        warmBorder: '#E7E1D8',
        terra: {
          DEFAULT: '#B84A27',
          dark: '#963819',
          light: '#FBEEE8',
          soft: '#F2D7CA'
        },
        sage: {
          DEFAULT: '#3F6B4A',
          dark: '#2F5338',
          light: '#EAF3EC'
        },
        danger: {
          DEFAULT: '#B42318',
          dark: '#8F1B13',
          light: '#FEF3F2'
        },
        espresso: {
          DEFAULT: '#2B2520',
          muted: '#6B6058',
          light: '#756A61'
        }
      },
      fontFamily: {
        sans: ['"PingFang SC"', '"Hiragino Sans GB"', '"Microsoft YaHei"', '"Noto Sans SC"', 'system-ui', '-apple-system', 'sans-serif']
      },
      boxShadow: {
        warm: '0 1px 2px rgba(43, 37, 32, 0.04), 0 4px 16px -6px rgba(43, 37, 32, 0.06)',
        'warm-lg': '0 20px 50px -12px rgba(43, 37, 32, 0.22)'
      }
    }
  },
  plugins: []
};
