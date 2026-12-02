/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: { extend: { colors: { brand: { 50: "#eef6ff", 100: "#d9eaff", 500: "#0f6cbd", 600: "#0b5aa0", 700: "#094a84", 900: "#0b2540" } } } },
  plugins: [],
};
