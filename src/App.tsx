import { useState, useEffect } from 'react';
import { GoogleGenAI } from '@google/genai';
import ReactMarkdown from 'react-markdown';
import { Loader2, Send, Sparkles, Copy, Check, X, Trash2 } from 'lucide-react';

// Initialize lazily or handle missing key
let ai: GoogleGenAI | null = null;
try {
  ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || 'MISSING_API_KEY' });
} catch (error) {
  console.error("Failed to initialize GoogleGenAI:", error);
}

export default function App() {
  const [keyword, setKeyword] = useState('');
  const [audience, setAudience] = useState('');
  const [relatedKeywords, setRelatedKeywords] = useState('');
  const [writingMethod, setWritingMethod] = useState('standard');
  const [writingStyle, setWritingStyle] = useState('conversational');
  const [wordCount, setWordCount] = useState('1000');
  const [language, setLanguage] = useState('Indonesia');
  const [buyingKeyword, setBuyingKeyword] = useState('');
  const [locationKeyword, setLocationKeyword] = useState('');
  const [brandName, setBrandName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [referenceImage, setReferenceImage] = useState<string | null>(null);
  const [article, setArticle] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  // Article Images Map: { prompt: { url, loading } }
  const [articleImages, setArticleImages] = useState<Record<string, { url: string | null; loading: boolean }>>({});

  const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

  const generateWithRetry = async (fn: () => Promise<any>, retries = 3, initialDelay = 2000) => {
    let delay = initialDelay;
    for (let i = 0; i < retries; i++) {
      try {
        return await fn();
      } catch (err: any) {
        const isRateLimit = 
          err?.status === 429 || 
          err?.message?.includes('429') || 
          err?.message?.includes('quota') ||
          err?.message?.includes('RESOURCE_EXHAUSTED');
        
        if (isRateLimit && i < retries - 1) {
          console.warn(`Rate limit hit, retrying in ${delay}ms... (Attempt ${i + 1}/${retries})`);
          await sleep(delay);
          delay *= 2; // Exponential backoff
          continue;
        }
        throw err;
      }
    }
  };

  const convertToWebP = (base64Str: string): Promise<string> => {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          resolve(canvas.toDataURL('image/webp', 0.8));
        } else {
          resolve(base64Str);
        }
      };
      img.onerror = () => resolve(base64Str);
      img.src = base64Str;
    });
  };

  const generateArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyword || !audience) return;

    if (!ai || !process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === 'MISSING_API_KEY') {
      alert("API Key Gemini tidak ditemukan. Pastikan Anda telah menambahkan GEMINI_API_KEY di Environment Variables Vercel Anda.");
      return;
    }

    setIsLoading(true);
    setArticle('');
    setArticleImages({});
    setCopied(false);
    
    const methodPrompts: Record<string, string> = {
      standard: "Gunakan pendekatan SEO E-E-A-T standar yang informatif dan mendalam. WAJIB patuhi aturan Yoast SEO (kalimat aktif, kata transisi, sebaran subjudul).",
      aida: "Gunakan kerangka kerja AIDA (Attention, Interest, Desire, Action). WAJIB patuhi aturan Yoast SEO (kalimat aktif, kata transisi, sebaran subjudul).",
      aidca: "Gunakan kerangka kerja AIDCA (Attention, Interest, Desire, Conviction, Action). WAJIB patuhi aturan Yoast SEO (kalimat aktif, kata transisi, sebaran subjudul).",
      pas: "Gunakan kerangka kerja PAS (Problem, Agitation, Solution). WAJIB patuhi aturan Yoast SEO (kalimat aktif, kata transisi, sebaran subjudul).",
      fab: "Gunakan kerangka kerja FAB (Features, Advantages, Benefits). WAJIB patuhi aturan Yoast SEO (kalimat aktif, kata transisi, sebaran subjudul).",
      bab: "Gunakan kerangka kerja BAB (Before, After, Bridge). WAJIB patuhi aturan Yoast SEO (kalimat aktif, kata transisi, sebaran subjudul).",
      '4p': "Gunakan kerangka kerja 4P (Picture, Promise, Prove, Push). WAJIB patuhi aturan Yoast SEO (kalimat aktif, kata transisi, sebaran subjudul)."
    };

    const stylePrompts: Record<string, string> = {
      conversational: "Gaya bahasa santai, natural, seperti mengobrol dengan teman (Conversational).",
      formal: "Gaya bahasa formal, profesional, dan sangat terstruktur (Formal).",
      educational: "Gaya bahasa edukatif, serius, mendalam, dan informatif (Educational/Serious).",
      storytelling: "Gaya bahasa bercerita (Storytelling) yang emosional dan mengalir.",
      witty: "Gaya bahasa cerdas, sedikit humoris, dan menghibur (Witty/Humorous).",
      authoritative: "Gaya bahasa otoriter, tegas, dan menunjukkan kepakaran tinggi (Authoritative)."
    };

    const brandingInfo = brandName || phoneNumber ? `PENTING: Dalam setiap deskripsi gambar [IMAGE_PROMPT], pastikan untuk menyertakan instruksi agar AI menyisipkan teks "${brandName}" dan "${phoneNumber}" sebagai elemen branding di latar belakang atau sudut gambar secara estetis.` : '';

    const prompt = `Kamu adalah SEO Content Writer profesional yang tugasnya membuat artikel yang benar-benar unik, berbeda, dan tidak generik dibandingkan artikel lain di Google.
Tugas:
Tulis artikel SEO dengan sudut pandang unik, berbasis pengalaman (E-E-A-T), dan memberikan insight baru yang jarang dibahas.

TARGET PANJANG ARTIKEL: Minimal ${wordCount} kata.
BAHASA ARTIKEL: ${language}
METODE PENULISAN: ${methodPrompts[writingMethod] || methodPrompts.standard}
GAYA BAHASA: ${stylePrompts[writingStyle] || stylePrompts.conversational}

INPUT:
- Keyword Utama: ${keyword}
- Target audience: ${audience}
- Keyword turunan & Sinonim: ${relatedKeywords || 'Tidak ada'}
${buyingKeyword ? `- Keyword Buying (Transaksional): ${buyingKeyword}` : ''}
${locationKeyword ? `- Target Lokasi (Local SEO): ${locationKeyword}` : ''}
${brandName ? `- Nama Brand: ${brandName}` : ''}
${phoneNumber ? `- Nomor Telepon: ${phoneNumber}` : ''}

INSTRUKSI WAJIB:

1. SOFT SELLING & EDUKASI:
- Jangan agresif dalam promosi. 
- WAJIB mencantumkan nama brand/website di bagian awal artikel (paragraf pertama/pendahuluan) secara natural sebagai pengenalan.
- Hanya mention nama brand/website dan nomor WA maksimal 1 KALI LAGI di bagian akhir artikel (CTA) secara natural.
- JANGAN mengulang-ulang nama brand atau nomor telepon di tengah artikel.
- Fokus utama adalah edukasi yang bermanfaat bagi pembaca, terutama di bagian akhir sebelum penutup.

2. VIRAL HOOK & CTR:
- Gunakan pembukaan (hook) yang viral, relatable, dan memancing rasa penasaran tinggi (High CTR).
- Judul harus SEO friendly tapi tetap "klik-able".

3. ANTI GENERIK:
- Jangan menulis seperti artikel blog biasa. Hindari penjelasan umum yang sudah banyak di internet.
- Fokus pada hal yang jarang dibahas atau sering diabaikan.

4. UNIQUE ANGLE:
- Gunakan sudut pandang berbeda (kesalahan umum, pengalaman gagal, tips jarang diketahui, atau fakta yang sering disalahpahami).

5. EXPERIENCE (WAJIB):
- Tulis seolah penulis pernah mengalami, mencoba, atau membantu orang lain. Sisipkan cerita singkat yang realistis.

6. OPINI RINGAN:
- Tambahkan opini pribadi di beberapa bagian agar terasa seperti tulisan manusia, bukan mesin.

7. HUMAN WRITING STYLE:
- Gunakan gaya santai tapi tetap informatif. Variasikan panjang kalimat. Jangan terlalu rapi atau formal.
${buyingKeyword || locationKeyword ? `
8. OPTIMASI KEYWORD TRANSAKSIONAL & LOKAL (PENTING):
${buyingKeyword && locationKeyword ? `- WAJIB gabungkan Keyword Buying ("${buyingKeyword}") dan Keyword Lokasi ("${locationKeyword}") dengan Keyword Utama dan Keyword Turunan. Contoh format yang harus muncul di artikel: "${buyingKeyword} ${keyword} ${locationKeyword}" atau "${buyingKeyword} [keyword turunan] ${locationKeyword}". Gunakan kombinasi ini secara natural di judul, subjudul, dan isi artikel untuk mendominasi Local SEO.` : ''}
${buyingKeyword && !locationKeyword ? `- WAJIB gabungkan Keyword Buying ("${buyingKeyword}") dengan Keyword Utama dan Turunan. Contoh format: "${buyingKeyword} ${keyword}" atau "${buyingKeyword} [keyword turunan]". Gunakan secara natural untuk memancing niat pembelian.` : ''}
${!buyingKeyword && locationKeyword ? `- WAJIB gabungkan Keyword Lokasi ("${locationKeyword}") dengan Keyword Utama dan Turunan. Contoh format: "${keyword} ${locationKeyword}" atau "[keyword turunan] ${locationKeyword}". Gunakan secara natural untuk mendominasi pencarian lokal.` : ''}
` : ''}
INSTRUKSI SEO YOAST (WAJIB):
1. JUDUL (H1): Harus menarik, memancing klik, mengandung Keyword Utama di awal judul (maks 60 karakter).
2. META DESCRIPTION: Maksimal 155 karakter (JANGAN LEBIH). WAJIB mengandung Keyword Utama di bagian awal kalimat.
3. PARAGRAF PERTAMA: WAJIB memuat Keyword Utama di KALIMAT PERTAMA. Gunakan hook viral yang relatable.
4. KEPADATAN KATA KUNCI (KEYWORD DENSITY): Gunakan keyword secara natural (minimal 4-6 kali). JANGAN keyword stuffing.
5. SUBJUDUL (H2 & H3): Gunakan Keyword Utama atau sinonimnya di minimal satu H2 dan beberapa H3.
6. TAUTAN KE LUAR (OUTBOUND LINKS): Tambahkan minimal 1-2 tautan ke situs otoritas (Wikipedia/Berita/Edukasi) yang relevan.
7. TAUTAN INTERNAL (INTERNAL LINKS): Tambahkan minimal 1-2 placeholder tautan internal (misal: [Baca Juga: Judul Artikel Terkait]).
8. SEBARAN KEYWORD: Sebarkan Keyword Utama, Turunan, dan Sinonim secara merata.
9. KALIMAT AKTIF (ACTIVE VOICE): Gunakan kalimat aktif (minimal 90%). Batasi kalimat pasif.
10. SEBARAN SUBJUDUL: Pastikan setiap bagian teks di bawah subjudul tidak lebih dari 300 kata.
11. KATA TRANSISI (TRANSITION WORDS): Gunakan banyak kata transisi (minimal 30% dari total kalimat).
12. ORIGINALITAS: Artikel harus 100% original (maksimal plagiarisme 10%).

VISUAL OTOMATIS:
- Kamu WAJIB menyertakan baris instruksi gambar dengan format tepat: [IMAGE_PROMPT: deskripsi visual yang sangat detail]. 
- Kamu WAJIB menyertakan TEPAT 5 gambar tambahan di seluruh artikel.
- Gunakan Keyword Utama dan Keyword Turunan (Sinonim) di dalam deskripsi [IMAGE_PROMPT] agar terindex dengan baik di Google Gambar.
- Letakkan [IMAGE_PROMPT] di bawah H2/H3 yang paling relevan.
- ${brandingInfo}

STRUKTUR ARTIKEL:
1. Judul (H1)
2. Meta Description
3. Pendahuluan (Viral Hook + Masalah relatable + Keyword Utama + Nama Brand/Website)
4. Pembahasan (4–6 subjudul H2): Fokus insight unik, pengalaman, tips praktis, dan edukasi mendalam.
5. Bagian Khusus: "Kesalahan yang sering tidak disadari" dan "Hal yang jarang dibahas tapi penting".
6. FAQ (3 pertanyaan spesifik, bukan umum).
7. Kesimpulan (Edukasi akhir + Opini pribadi + CTA Soft Selling 1x).

PENTING: Pastikan format [IMAGE_PROMPT: ...] tertulis dengan benar. Artikel harus terasa seperti ditulis manusia berpengalaman dan berbeda dari artikel lain di Google.`;

    try {
      const contents: any[] = [{ parts: [{ text: prompt }] }];
      
      if (referenceImage) {
        const base64Data = referenceImage.split(',')[1];
        const mimeType = referenceImage.split(';')[0].split(':')[1];
        contents[0].parts.push({
          inlineData: {
            mimeType: mimeType,
            data: base64Data
          }
        });
        contents[0].parts.push({ text: "Gunakan gambar referensi yang diunggah sebagai inspirasi visual untuk artikel dan gambar yang dihasilkan." });
      }

      const response = await generateWithRetry(() => ai.models.generateContentStream({
        model: 'gemini-3.1-pro-preview',
        contents: contents,
        config: {
          systemInstruction: `Kamu adalah SEO Content Writer profesional yang sangat patuh pada aturan Yoast SEO. 
          Tugas utamamu adalah menulis artikel yang benar-benar unik, berbeda, dan tidak generik.
          1. SOFT SELLING: Jangan agresif. WAJIB mencantumkan nama brand/website di bagian awal (paragraf pertama) secara natural. Hanya mention website/brand dan nomor WA maksimal 1 KALI LAGI di akhir artikel secara natural.
          2. EDUKASI: Fokus pada memberikan nilai edukasi yang mendalam, terutama di bagian akhir artikel.
          3. VIRAL HOOK: Gunakan pembukaan (hook) yang viral, relatable, dan memancing CTR tinggi.
          4. ANTI GENERIK: Hindari penjelasan umum. Fokus pada insight baru dan tips praktis berbasis pengalaman.
          5. HUMAN WRITING: Gunakan kalimat aktif (minimal 90%), banyak kata transisi (minimal 30%), dan gaya bahasa santai tapi informatif.
          6. SEO: Keyword utama di awal judul, meta description (maks 155 karakter), dan KALIMAT PERTAMA paragraf pertama.
          7. ORIGINALITAS: Jamin 100% originalitas (plagiarisme < 10%).
          8. VISUAL: Selalu sertakan TEPAT 5 [IMAGE_PROMPT: ...] di tempat yang relevan. Gunakan Keyword Utama dan Keyword Turunan di dalam deskripsi visual agar terindex di Google Gambar.`,
          temperature: 0.7,
          topP: 0.95,
        }
      }));

      let fullText = '';
      for await (const chunk of response) {
        fullText += chunk.text;
        setArticle(fullText);
      }

      // After text generation, extract and generate images
      const imageRegex = /\[IMAGE_PROMPT:\s*(.*?)\]/g;
      const matches = [...fullText.matchAll(imageRegex)];
      
      // Limit to 5 images total (including reference image if provided)
      const maxGenerated = referenceImage ? 4 : 5;
      const promptsToGenerate = matches.slice(0, maxGenerated).map(m => m[1]);
      
      // Initialize image states
      const initialImages: Record<string, { url: string | null; loading: boolean }> = {};
      promptsToGenerate.forEach(p => {
        initialImages[p] = { url: null, loading: true };
      });
      setArticleImages(initialImages);

      // Generate images sequentially to avoid rate limits
      for (let index = 0; index < promptsToGenerate.length; index++) {
        const imgPrompt = promptsToGenerate[index];
        try {
          // Add a small delay between requests to be gentle on the API
          if (index > 0) await sleep(1500);

          // Enhance prompt with branding and reference instructions
          let enhancedPrompt = `Buat gambar 1:1 (square) berkualitas tinggi untuk artikel SEO. Deskripsi visual: ${imgPrompt}.`;
          if (brandName || phoneNumber) {
            enhancedPrompt += ` Tambahkan teks branding "${brandName} ${phoneNumber}" di latar belakang gambar secara halus, profesional, dan estetis.`;
          }
          
          const parts: any[] = [{ text: enhancedPrompt }];
          
          if (referenceImage) {
            enhancedPrompt += ` Gunakan gambar referensi yang disediakan sebagai panduan gaya, warna, dan tema untuk menjaga konsistensi visual. Pastikan gambar tetap 1:1 (square) dan tidak berubah bentuk atau terdistorsi.`;
            parts[0].text = enhancedPrompt; // Update text part with reference instruction
            
            const base64Data = referenceImage.split(',')[1];
            const mimeType = referenceImage.split(';')[0].split(':')[1];
            parts.push({
              inlineData: {
                data: base64Data,
                mimeType: mimeType
              }
            });
          }

          const imgResponse = await generateWithRetry(() => ai.models.generateContent({
            model: 'gemini-2.5-flash-image',
            contents: { parts },
            config: { imageConfig: { aspectRatio: '1:1' } },
          }));

          let imageUrl = null;
          for (const part of imgResponse.candidates?.[0]?.content?.parts || []) {
            if (part.inlineData) {
              const rawUrl = `data:image/png;base64,${part.inlineData.data}`;
              // Convert to WebP for lightweight results
              imageUrl = await convertToWebP(rawUrl);
              break;
            }
          }

          setArticleImages(prev => ({
            ...prev,
            [imgPrompt]: { url: imageUrl, loading: false }
          }));
        } catch (err) {
          console.error('Error generating article image:', err);
          setArticleImages(prev => ({
            ...prev,
            [imgPrompt]: { url: null, loading: false }
          }));
        }
      }
    } catch (error: any) {
      console.error('Error generating article:', error);
      setArticle(`Maaf, terjadi kesalahan saat membuat artikel: ${error?.message || 'Silakan coba lagi.'}`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setReferenceImage(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const copyToClipboard = async () => {
    try {
      // Generate HTML content for rich text copy
      let htmlContent = article;
      
      // Basic Markdown to HTML conversion for common elements
      htmlContent = htmlContent
        .replace(/^# (.*$)/gim, '<h1>$1</h1>')
        .replace(/^## (.*$)/gim, '<h2>$1</h2>')
        .replace(/^### (.*$)/gim, '<h3>$1</h3>')
        .replace(/^\* (.*$)/gim, '<ul><li>$1</li></ul>')
        .replace(/<\/ul>\n<ul>/gim, '')
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        .replace(/\*(.*?)\*/g, '<em>$1</em>')
        .replace(/\n/g, '<br/>');

      // Add main reference image if exists
      if (referenceImage) {
        htmlContent = `<div style="margin-bottom: 20px;"><img src="${referenceImage}" style="max-width: 100%; height: auto; border-radius: 10px;" alt="${keyword} - Referensi Utama SEO"/></div>` + htmlContent;
      }

      // Replace image prompts with actual images
      for (const promptText in articleImages) {
        const imgData = articleImages[promptText];
        if (imgData.url) {
          const imgTag = `<div style="margin: 20px 0;"><img src="${imgData.url}" style="max-width: 100%; height: auto; border-radius: 10px;" alt="${promptText}"/></div>`;
          // Use a more robust regex for replacement
          const escapedPrompt = promptText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const promptRegex = new RegExp(`\\[IMAGE_PROMPT:\\s*${escapedPrompt}\\]`, 'g');
          htmlContent = htmlContent.replace(promptRegex, imgTag);
        }
      }

      // Wrap in a div for better styling when pasted
      const finalHtml = `<div style="font-family: sans-serif; line-height: 1.6; color: #333; max-width: 800px; margin: auto;">${htmlContent}</div>`;

      // Copy as HTML
      const blob = new Blob([finalHtml], { type: 'text/html' });
      const textBlob = new Blob([article], { type: 'text/plain' });
      
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': blob,
          'text/plain': textBlob
        })
      ]);

      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Gagal menyalin:', err);
      // Fallback to plain text
      navigator.clipboard.writeText(article);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const downloadArticle = () => {
    let htmlContent = article;
    
    // Basic Markdown to HTML conversion
    htmlContent = htmlContent
      .replace(/^# (.*$)/gim, '<h1>$1</h1>')
      .replace(/^## (.*$)/gim, '<h2>$1</h2>')
      .replace(/^### (.*$)/gim, '<h3>$1</h3>')
      .replace(/^\* (.*$)/gim, '<ul><li>$1</li></ul>')
      .replace(/<\/ul>\n<ul>/gim, '')
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.*?)\*/g, '<em>$1</em>')
      .replace(/\n/g, '<br/>');

    // Add main reference image if exists
    if (referenceImage) {
      htmlContent = `<div style="margin-bottom: 20px;"><img src="${referenceImage}" style="max-width: 100%; height: auto; border-radius: 10px;" alt="${keyword} - Referensi Utama SEO"/></div>` + htmlContent;
    }

    // Replace image prompts with actual images
    for (const promptText in articleImages) {
      const imgData = articleImages[promptText];
      if (imgData.url) {
        const imgTag = `<div style="margin: 20px 0;"><img src="${imgData.url}" style="max-width: 100%; height: auto; border-radius: 10px;" alt="${promptText}"/></div>`;
        const escapedPrompt = promptText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const promptRegex = new RegExp(`\\[IMAGE_PROMPT:\\s*${escapedPrompt}\\]`, 'g');
        htmlContent = htmlContent.replace(promptRegex, imgTag);
      }
    }

    const fullHtml = `
      <!DOCTYPE html>
      <html lang="id">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>${keyword} - Artikel SEO</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; line-height: 1.8; color: #333; max-width: 800px; margin: 40px auto; padding: 0 20px; background-color: #f9fafb; }
          .container { background: white; padding: 40px; border-radius: 16px; shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1); border: 1px solid #e5e7eb; }
          img { max-width: 100%; height: auto; border-radius: 12px; display: block; margin: 0 auto; box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1); }
          h1 { color: #111827; font-size: 2.5rem; line-height: 1.2; margin-bottom: 1.5rem; }
          h2 { color: #1f2937; font-size: 1.8rem; margin-top: 2.5rem; margin-bottom: 1rem; border-bottom: 2px solid #f3f4f6; padding-bottom: 0.5rem; }
          h3 { color: #374151; font-size: 1.4rem; margin-top: 2rem; }
          p { margin-bottom: 1.25rem; }
          ul { margin-bottom: 1.25rem; padding-left: 1.5rem; }
          li { margin-bottom: 0.5rem; }
          .meta-box { background: #f3f4f6; padding: 15px; border-radius: 8px; margin-bottom: 30px; font-size: 0.9rem; border-left: 4px solid #3b82f6; }
        </style>
      </head>
      <body>
        <div class="container">
          ${htmlContent}
        </div>
      </body>
      </html>
    `;

    const blob = new Blob([fullHtml], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${keyword.replace(/\s+/g, '-').toLowerCase()}-artikel.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 via-indigo-50 to-purple-100 text-slate-900 font-sans">
      <header className="bg-white/80 backdrop-blur-md border-b border-slate-200 sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="bg-blue-600 p-2 rounded-lg">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-xl font-bold tracking-tight">SEO E-E-A-T Writer</h1>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Form Section */}
          <div className="lg:col-span-4 space-y-6">
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
              <div className="p-6">
                <h2 className="text-lg font-semibold mb-4">Detail Artikel</h2>
                <form onSubmit={generateArticle} className="space-y-4">
                  <div>
                    <label htmlFor="keyword" className="block text-sm font-medium text-slate-700 mb-1">
                          Keyword Utama <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="text"
                          id="keyword"
                          required
                          value={keyword}
                          onChange={(e) => setKeyword(e.target.value)}
                          placeholder="Contoh: cara belajar SEO"
                          className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all"
                        />
                      </div>

                      <div>
                        <label htmlFor="audience" className="block text-sm font-medium text-slate-700 mb-1">
                          Target Audience <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="text"
                          id="audience"
                          required
                          value={audience}
                          onChange={(e) => setAudience(e.target.value)}
                          placeholder="Contoh: pemula yang baru buat blog"
                          className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all"
                        />
                      </div>

                      <div>
                        <label htmlFor="relatedKeywords" className="block text-sm font-medium text-slate-700 mb-1">
                          Keyword Turunan (Opsional)
                        </label>
                        <textarea
                          id="relatedKeywords"
                          value={relatedKeywords}
                          onChange={(e) => setRelatedKeywords(e.target.value)}
                          placeholder="Contoh: belajar SEO gratis, SEO untuk pemula, optimasi website"
                          rows={3}
                          className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all resize-none"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="buyingKeyword" className="block text-sm font-medium text-slate-700 mb-1">
                            Keyword Buying
                          </label>
                          <input
                            type="text"
                            id="buyingKeyword"
                            value={buyingKeyword}
                            onChange={(e) => setBuyingKeyword(e.target.value)}
                            placeholder="Contoh: jual, beli, produsen"
                            className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all"
                          />
                        </div>
                        <div>
                          <label htmlFor="locationKeyword" className="block text-sm font-medium text-slate-700 mb-1">
                            Keyword Lokasi
                          </label>
                          <input
                            type="text"
                            id="locationKeyword"
                            value={locationKeyword}
                            onChange={(e) => setLocationKeyword(e.target.value)}
                            placeholder="Contoh: Jakarta, seluruh Indonesia"
                            className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all"
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="writingMethod" className="block text-sm font-medium text-slate-700 mb-1">
                          Metode Penulisan <span className="text-red-500">*</span>
                        </label>
                        <select
                          id="writingMethod"
                          value={writingMethod}
                          onChange={(e) => setWritingMethod(e.target.value)}
                          className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all bg-white"
                        >
                          <option value="standard">Standar SEO E-E-A-T</option>
                          <option value="aida">AIDA (Attention, Interest, Desire, Action)</option>
                          <option value="aidca">AIDCA (+ Conviction)</option>
                          <option value="pas">PAS (Problem, Agitation, Solution)</option>
                          <option value="fab">FAB (Features, Advantages, Benefits)</option>
                          <option value="bab">BAB (Before, After, Bridge)</option>
                          <option value="4p">4P (Picture, Promise, Prove, Push)</option>
                        </select>
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="writingStyle" className="block text-sm font-medium text-slate-700 mb-1">
                            Gaya Bahasa
                          </label>
                          <select
                            id="writingStyle"
                            value={writingStyle}
                            onChange={(e) => setWritingStyle(e.target.value)}
                            className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all bg-white"
                          >
                            <option value="conversational">Santai (Ngobrol)</option>
                            <option value="formal">Formal & Profesional</option>
                            <option value="educational">Edukasi & Serius</option>
                            <option value="storytelling">Storytelling</option>
                            <option value="witty">Cerdas & Humoris</option>
                            <option value="authoritative">Otoriter (Pakar)</option>
                          </select>
                        </div>

                        <div>
                          <label htmlFor="wordCount" className="block text-sm font-medium text-slate-700 mb-1">
                            Jumlah Kata
                          </label>
                          <select
                            id="wordCount"
                            value={wordCount}
                            onChange={(e) => setWordCount(e.target.value)}
                            className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all bg-white"
                          >
                            <option value="500">500 Kata</option>
                            <option value="1000">1000 Kata</option>
                            <option value="1500">1500 Kata</option>
                            <option value="2000">2000 Kata</option>
                            <option value="3000">3000 Kata</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-4">
                        <div>
                          <label htmlFor="language" className="block text-sm font-medium text-slate-700 mb-1">
                            Bahasa Artikel (Opsional)
                          </label>
                          <select
                            id="language"
                            value={language}
                            onChange={(e) => setLanguage(e.target.value)}
                            className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all bg-white"
                          >
                            <option value="Indonesia">Indonesia</option>
                            <option value="Inggris">Inggris (English)</option>
                            <option value="Mandarin">Mandarin (Chinese)</option>
                            <option value="Jepang">Jepang (Japanese)</option>
                            <option value="Korea">Korea (Korean)</option>
                            <option value="Arab">Arab (Arabic)</option>
                            <option value="Spanyol">Spanyol (Spanish)</option>
                            <option value="Prancis">Prancis (French)</option>
                            <option value="Jerman">Jerman (German)</option>
                            <option value="Rusia">Rusia (Russian)</option>
                          </select>
                        </div>
                      </div>

                      <div className="space-y-4 pt-2 border-t border-slate-100">
                        <h3 className="text-sm font-semibold text-slate-800 flex items-center gap-2">
                          <Sparkles className="w-4 h-4 text-blue-500" />
                          Branding & Referensi (Opsional)
                        </h3>
                        
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <label htmlFor="brandName" className="block text-sm font-medium text-slate-700 mb-1">
                              Nama Brand
                            </label>
                            <input
                              type="text"
                              id="brandName"
                              value={brandName}
                              onChange={(e) => setBrandName(e.target.value)}
                              placeholder="Nama Bisnis"
                              className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all"
                            />
                          </div>
                          <div>
                            <label htmlFor="phoneNumber" className="block text-sm font-medium text-slate-700 mb-1">
                              No. Telepon
                            </label>
                            <input
                              type="text"
                              id="phoneNumber"
                              value={phoneNumber}
                              onChange={(e) => setPhoneNumber(e.target.value)}
                              placeholder="0812..."
                              className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-sm font-medium text-slate-700 mb-1">
                            Gambar Referensi
                          </label>
                          <div className="flex items-center justify-center w-full">
                            <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-slate-300 border-dashed rounded-lg cursor-pointer bg-slate-50 hover:bg-slate-100 transition-colors">
                              {referenceImage ? (
                                <div className="relative w-full h-full p-2">
                                  <img src={referenceImage} alt="Preview" className="w-full h-full object-contain rounded-md" />
                                  <button 
                                    onClick={(e) => { e.preventDefault(); setReferenceImage(null); }}
                                    className="absolute top-1 right-1 bg-white text-red-500 p-1.5 rounded-full hover:bg-red-50 shadow-md transition-all border border-red-100"
                                    title="Hapus gambar"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <div className="flex flex-col items-center justify-center pt-5 pb-6">
                                  <Send className="w-8 h-8 mb-3 text-slate-400 rotate-90" />
                                  <p className="mb-2 text-sm text-slate-500"><span className="font-semibold">Klik untuk upload</span> atau drag and drop</p>
                                  <p className="text-xs text-slate-400">PNG, JPG (Maks. 2MB)</p>
                                </div>
                              )}
                              <input type="file" className="hidden" accept="image/*" onChange={handleImageUpload} />
                            </label>
                          </div>
                          <p className="text-[10px] text-slate-400 mt-1 italic">
                            *Nama brand & No. HP akan disisipkan otomatis di latar belakang gambar artikel.
                          </p>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={isLoading || !keyword || !audience}
                        className="w-full bg-blue-600 hover:bg-blue-700 text-white font-medium py-2.5 px-4 rounded-lg flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed mt-6"
                      >
                        {isLoading ? (
                          <>
                            <Loader2 className="w-5 h-5 animate-spin" />
                            Menulis Artikel...
                          </>
                        ) : (
                          <>
                            <Send className="w-5 h-5" />
                            Generate Artikel
                          </>
                        )}
                      </button>
                    </form>
              </div>
            </div>
            
            <div className="bg-blue-50 p-6 rounded-2xl border border-blue-100 text-sm text-blue-800">
              <h3 className="font-semibold mb-2 flex items-center gap-2">
                <Sparkles className="w-4 h-4" />
                Pro Tips
              </h3>
              <ul className="list-disc pl-5 space-y-1">
                <li>Gunakan keyword yang spesifik (long-tail keyword) untuk hasil terbaik.</li>
                <li>Deskripsikan audiens sedetail mungkin agar gaya bahasa lebih pas.</li>
                <li>Artikel akan ditulis dengan prinsip E-E-A-T (Experience, Expertise, Authoritativeness, Trustworthiness).</li>
              </ul>
            </div>
          </div>

          {/* Result Section */}
          <div className="lg:col-span-8">
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 h-full min-h-[600px] flex flex-col">
              <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/50 rounded-t-2xl">
                <h2 className="font-semibold text-slate-800">Hasil Artikel</h2>
                {article && (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={downloadArticle}
                      className="flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-blue-600 transition-colors px-3 py-1.5 rounded-md hover:bg-blue-50"
                      title="Unduh sebagai HTML"
                    >
                      <Send className="w-4 h-4 rotate-90" />
                      Unduh
                    </button>
                    <button
                      onClick={copyToClipboard}
                      className="flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-blue-600 transition-colors px-3 py-1.5 rounded-md hover:bg-blue-50"
                    >
                      {copied ? (
                        <>
                          <Check className="w-4 h-4 text-green-600" />
                          <span className="text-green-600">Tersalin!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" />
                          Salin
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
              
              <div className="p-6 md:p-8 flex-1 overflow-auto">
                {isLoading ? (
                  <div className="h-full flex flex-col items-center justify-center text-slate-400 space-y-4 py-20">
                    <Loader2 className="w-12 h-12 animate-spin text-blue-500" />
                    <div className="text-center">
                      <p className="text-lg font-semibold text-slate-700">Menulis Artikel Terbaik...</p>
                      <p className="text-sm">AI sedang merangkai kata, menyusun struktur SEO, dan membuat visual.</p>
                    </div>
                  </div>
                ) : article ? (
                  <div className="prose prose-slate max-w-none prose-headings:font-bold prose-h1:text-3xl prose-h2:text-2xl prose-h3:text-xl prose-a:text-blue-600 hover:prose-a:text-blue-500">
                    {referenceImage && (
                      <div className="mb-8 rounded-xl overflow-hidden border border-slate-200 bg-slate-50 shadow-sm">
                        <img 
                          src={referenceImage} 
                          alt="Referensi Utama" 
                          className="w-full aspect-square object-cover"
                          referrerPolicy="no-referrer"
                        />
                        <div className="bg-slate-100 p-3">
                          <p className="text-xs text-slate-600 italic font-medium">Gambar Referensi Utama</p>
                        </div>
                      </div>
                    )}
                    <ReactMarkdown
                      components={{
                        p: ({ children }) => {
                          const text = children?.toString() || '';
                          const match = text.match(/\[IMAGE_PROMPT:\s*(.*?)\]/);
                          if (match) {
                            const promptText = match[1];
                            const imgData = articleImages[promptText];
                            
                            if (!imgData) return null;

                            return (
                              <div className="my-8 rounded-xl overflow-hidden border border-slate-200 bg-slate-50 shadow-sm">
                                {imgData.loading ? (
                                  <div className="aspect-square flex flex-col items-center justify-center gap-3 text-slate-400">
                                    <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
                                    <p className="text-sm font-medium animate-pulse">Membuat visual otomatis...</p>
                                  </div>
                                ) : imgData.url ? (
                                  <div className="group relative">
                                    <img 
                                      src={imgData.url} 
                                      alt={promptText} 
                                      className="w-full aspect-square object-cover"
                                      referrerPolicy="no-referrer"
                                    />
                                    <div className="absolute top-2 right-2 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                      <button
                                        onClick={() => {
                                          const a = document.createElement('a');
                                          a.href = imgData.url!;
                                          a.download = `${promptText.slice(0, 30).replace(/\s+/g, '-')}.png`;
                                          a.click();
                                        }}
                                        className="bg-white/90 backdrop-blur p-2 rounded-full shadow-lg hover:bg-white text-blue-600 transition-all"
                                        title="Unduh Gambar"
                                      >
                                        <Send className="w-4 h-4 rotate-90" />
                                      </button>
                                    </div>
                                  </div>
                                ) : (
                                  <div className="aspect-square flex items-center justify-center text-slate-400 italic text-sm">
                                    Gagal memuat gambar untuk: {promptText}
                                  </div>
                                )}
                              </div>
                            );
                          }
                          return <p>{children}</p>;
                        }
                      }}
                    >
                      {article}
                    </ReactMarkdown>
                  </div>
                ) : (
                  <div className="h-full flex flex-col items-center justify-center text-slate-400 space-y-4 py-20">
                    <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center">
                      <Sparkles className="w-8 h-8 text-slate-300" />
                    </div>
                    <p className="text-center max-w-sm">
                      Belum ada artikel. Masukkan keyword dan target audiens di form sebelah kiri untuk mulai membuat artikel SEO berkualitas tinggi.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
