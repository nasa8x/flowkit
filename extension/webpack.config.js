const path = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const { CleanWebpackPlugin } = require('clean-webpack-plugin');
const TerserPlugin = require('terser-webpack-plugin');
const CssMinimizerPlugin = require('css-minimizer-webpack-plugin');
const CopyPlugin = require('copy-webpack-plugin');
const webpack = require('webpack');

const ENV = require('dotenv-webpack');

module.exports = (env, argv) => {
    //  console.log(argv, env);

    const prod = argv.mode === 'production';
    const filename = '[name]'; // '[contenthash:6]'; //prod ? '[name].[contenthash:6]' : '[name]/app';
    const BASE_URL = process.env.BASE_URL ?? '/';

    return {
        mode: argv.mode,
        target: 'web',
        devtool: prod ? false : 'source-map',

        entry: {
            main: './src/main.tsx',
            background: './src/background.ts',
            content: './src/content.ts',
            injected: './src/injected.ts',
        },
        resolve: {
            extensions: ['.ts', '.tsx', '.js', '.jsx'], // Allows importing without extensions
            alias: {
                '@': path.resolve(__dirname, 'src'),
            },
        },

        output: {
            path: path.join(__dirname, './dist'),
            //filename: '[name].[hash:8].js',
            filename: filename + '.js',
            publicPath: BASE_URL,
            clean: prod,
            // chunkFilename: '[name]/chunk.js',
            //sourceMapFilename: '[name].map'
        },
        externals: ['crypto'],
        optimization: {
            minimize: prod,

            minimizer: [new TerserPlugin(), new CssMinimizerPlugin()],
        },

        performance: { hints: prod ? false : 'warning' },
        stats: {
            chunks: true,
            chunkRelations: true,
        },

        module: {
            rules: [
                // {
                //     test: /\.(ts|tsx)$/,
                //     exclude: /node_modules/,
                //     use: {
                //         loader: 'ts-loader',
                //         options: {
                //             transpileOnly: false, // Tăng tốc build (type check riêng nếu cần)
                //             // configFile: path.resolve(__dirname, 'tsconfig.json') // nếu cần chỉ định rõ
                //             // jsx: 'react-jsx', // Sử dụng JSX runtime mới
                //         },
                //     },
                // },
                {
                    test: /\.(ts|tsx)$/,
                    exclude: /node_modules/,
                    use: [
                        {
                            loader: 'babel-loader',
                            options: {
                                presets: [
                                    '@babel/preset-env',
                                    ['@babel/preset-react', { runtime: 'automatic' }], // quan trọng: automatic
                                    '@babel/preset-typescript',
                                ],
                                cacheDirectory: true,
                            },
                        },
                    ],
                },
                {
                    test: /\.css$/,
                    use: [
                        MiniCssExtractPlugin.loader,
                        {
                            loader: 'css-loader',
                            options: {
                                importLoaders: 1,
                                // Nếu bạn dùng CSS Modules thì mở phần này
                                // modules: {
                                //   localIdentName: isProduction
                                //     ? '[hash:base64:8]'
                                //     : '[name]__[local]--[hash:base64:5]',
                                // },
                            },
                        },
                        'postcss-loader',
                    ],
                },

                // Assets (ảnh, font, svg...)
                {
                    test: /\.(png|jpe?g|gif|svg|webp|woff2?|eot|ttf|otf)$/i,
                    type: 'asset/resource',
                    generator: {
                        filename: 'assets/[name].[hash:8][ext]',
                    },
                },
            ],
        },

        plugins: [
            new CleanWebpackPlugin(),
            new HtmlWebpackPlugin({
                filename: 'index.html',
                template: 'public/index.html',
                inject: 'body', // append to body
                scriptLoading: 'defer',
                // hash: true,
                xhtml: true,
                chunks: ['main']
            }),

            new ENV({
                path: `.env.${argv.mode}`,
                // safe: true
            }),
            new webpack.EnvironmentPlugin({
                DEBUG: !prod,
            }),

            new MiniCssExtractPlugin({
                filename: filename + '.css',
            }),

            new webpack.optimize.LimitChunkCountPlugin({
                maxChunks: 2,
            }),

            // new PreloadWebpackPlugin({
            //     rel: 'preload',
            //     as: 'script'
            // }),

            // new webpack.optimize.MinChunkSizePlugin({
            //     minChunkSize: 25000, // Minimum number of characters
            // }),

            new CopyPlugin({
                patterns: [
                    {
                        from: path.resolve(__dirname, 'public'),
                        to: path.resolve(__dirname, 'dist'),
                        globOptions: {
                            ignore: ['**/index.html'], // Quan trọng: không copy index.html
                        },
                        noErrorOnMissing: true,
                    },
                ],
            }),
        ],
        devServer: {
            static: './dist',
            hot: true,
            historyApiFallback: true,
            port: 3000,
            client: {
                overlay: {
                    errors: true,
                    warnings: false,
                },
            },
        },
    };
};
