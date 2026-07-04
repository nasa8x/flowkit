export const isChromeExtension = () => {
    return typeof chrome !== 'undefined' && chrome?.runtime?.id;
};

/**
 * Hàm detect và parse các loại prompt cấu trúc khác nhau
 */
export const parsePrompts = (input: string): string[] => {
    const trimmedInput = input.trim();
    if (!trimmedInput) return [];

    // 1. Kiểm tra cấu trúc JSON trước (Ưu tiên cao nhất)
    // Regex này tìm các khối bắt đầu bằng { và kết thúc bằng }
    const jsonRegex = /\{[\s\S]*?\}/g;
    const jsonMatches = trimmedInput.match(jsonRegex);

    if (jsonMatches) {
        // Nếu là JSON hợp lệ, trả về từng khối JSON đã format
        return jsonMatches.map((item) => item.trim());
    }

    // 2. Kiểm tra cấu trúc Separator ---
    if (trimmedInput.includes('---')) {
        return trimmedInput
            .split(/\n\s*---\s*\n/g) // Tách theo dòng chứa ---
            .map((block) => block.trim())
            .filter((block) => block.length > 0);
    }

    // 3. Mặc định: One prompt per line
    return trimmedInput
        .split(/\n+/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
};
