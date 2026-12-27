const path = require('path');

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [path.join(__dirname, '../public/index.html')],
  theme: {
    extend: {
      colors: {
        cream: '#FAF6F0',
        card: '#FFFDF9',
        warmBorder: '#EBE1D4',
        terra: {
          DEFAULT: '#D96B38',
          dark: '#BD5626',
          light: '#FDF0E8',
          soft: '#F7DFD0'
        },
        sage: {
          DEFAULT: '#5A8A65',
          dark: '#467050',
          light: '#EEF5F0'
        },
        espresso: {
          DEFAULT: '#3A2E2A',
          muted: '#7C6D65',
          light: '#A89990'
        }
      },
      fontFamily: {
        sans: ['"PingFang SC"', '"Hiragino Sans GB"', '"Microsoft YaHei"', '"Inter"', 'system-ui', 'sans-serif']
      },
      boxShadow: {
        warm: '0 4px 20px -4px rgba(120, 82, 54, 0.08)',
        'warm-lg': '0 10px 30px -6px rgba(120, 82, 54, 0.14)'
      }
    }
  },
  plugins: []
};
