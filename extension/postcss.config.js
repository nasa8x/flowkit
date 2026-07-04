module.exports = {
    plugins: [
        require('@tailwindcss/postcss'),
        require('autoprefixer'),

        // process.env.NODE_ENV === 'production' &&
        //     require('@fullhuman/postcss-purgecss')({
        //         content: ['./public/index.html', './src/**/*.{js,jsx,ts,tsx}'],
        //         defaultExtractor: (content) => content.match(/[\w-/:]+(?<!:)/g) || [],
        //         safelist: {
        //             standard: [/^safelist-/], // thêm class bạn muốn giữ lại
        //         },
        //     }),
    ].filter(Boolean),
};
