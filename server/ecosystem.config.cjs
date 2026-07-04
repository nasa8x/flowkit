module.exports = {
	apps: [
		{
			name: "flowkit",
			script: "./dist/server",
			interpreter: "none",
			cwd: __dirname, // Đảm bảo CWD = thư mục chứa pm2.config.js
			max_memory_restart: "1G",
			restart_delay: 5000,
			exp_backoff_restart_delay: 5000,
			env_production: {
				NODE_ENV: "production",
			},
		},
	],
};
