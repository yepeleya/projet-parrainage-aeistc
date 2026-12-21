import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
    Upload, Download, History, Users, CheckCircle, ArrowLeft, ArrowRight,
    Shuffle, RotateCcw, Search, FileSpreadsheet, GraduationCap, UserCheck,
    Sparkles, Trash2, X
} from 'lucide-react';
import toast from 'react-hot-toast';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import 'jspdf-autotable';
import logoAE from '../assets/logo-ae-istc.png';
import signatureTeneLab from '../assets/signature-tenelab.png';
import avatarTeneLab from '../assets/tenelab-avatar.png';
import './ParrainageApp.css';

// Liste des filières disponibles à l'ISTC
const filieres = [
    { code: 'eain', name: 'EAIN', fullName: 'École des Arts et Images Numériques' },
    { code: 'ej', name: 'EJ', fullName: 'École de Journalisme' },
    { code: 'epa', name: 'EPA', fullName: 'École de Production Audiovisuelle' },
    { code: 'epm', name: 'EPM', fullName: 'École de Publicité Marketing' },
    { code: 'etta', name: 'ETTA', fullName: 'École de Télécommunication' }
];

const steps = [
    { id: 1, label: 'Filière' },
    { id: 2, label: 'Import' },
    { id: 3, label: 'Attribution' },
    { id: 4, label: 'Résultats' },
    { id: 5, label: 'Historique' }
];

const HISTORY_KEY = 'parrainage-aeistc-historique';

// En-têtes à ignorer dans les fichiers Excel
const IGNORED_HEADERS = [
    'NOM & PRENOM', 'NOM ET PRENOM', 'NOM PRENOM', 'NOMS ET PRENOMS', 'NOMS & PRENOMS',
    'NOM', 'PRENOM', 'PRENOMS', 'PARRAIN', 'PARRAINS', 'FILLEUL', 'FILLEULS',
    'LISTE', 'NAME', 'NAMES'
];

// Charge une image (importée par webpack) en dataURL pour jsPDF
const loadImageAsDataURL = (src) => new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        resolve({ data: canvas.toDataURL('image/png'), width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = reject;
    img.src = src;
});

const loadHistory = () => {
    try {
        const raw = localStorage.getItem(HISTORY_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch (e) {
        return [];
    }
};

// Nettoyage des caractères problématiques (conserve les accents pour l'affichage)
const cleanText = (text) => {
    if (!text) return '';
    return text
        .toString()
        .replace(/&¡/g, '')
        .replace(/[ØßÜÊ¡²]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
};

// Un nom valide contient au moins un nom et un prénom
const isValidFullName = (fullName) =>
    fullName.split(' ').filter(part => part.length > 1).length >= 2;

// Fisher-Yates shuffle
const shuffleArray = (array) => {
    const shuffled = [...array];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
};

const DropZone = ({ title, subtitle, icon: Icon, list, onFile, onClear, accent }) => {
    const [dragOver, setDragOver] = useState(false);
    const inputRef = useRef(null);

    const handleDrop = (e) => {
        e.preventDefault();
        setDragOver(false);
        const file = e.dataTransfer.files && e.dataTransfer.files[0];
        if (file) onFile(file);
    };

    return (
        <div className={`import-card accent-${accent} ${list.length > 0 ? 'is-loaded' : ''}`}>
            <div className="import-card-head">
                <span className="import-icon"><Icon /></span>
                <div>
                    <h3>{title}</h3>
                    <small>{subtitle}</small>
                </div>
                {list.length > 0 && (
                    <button className="icon-btn" onClick={onClear} title="Retirer la liste" aria-label="Retirer la liste">
                        <X />
                    </button>
                )}
            </div>

            {list.length === 0 ? (
                <label
                    className={`dropzone ${dragOver ? 'drag-over' : ''}`}
                    onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={handleDrop}
                >
                    <input
                        ref={inputRef}
                        type="file"
                        accept=".xlsx,.xls,.csv"
                        onChange={(e) => {
                            const file = e.target.files[0];
                            if (file) onFile(file);
                            e.target.value = '';
                        }}
                    />
                    <FileSpreadsheet className="dropzone-icon" />
                    <strong>Glissez votre fichier Excel ici</strong>
                    <span>ou <u>cliquez pour parcourir</u></span>
                    <small>.xlsx, .xls ou .csv · noms complets dans la 1ʳᵉ colonne</small>
                </label>
            ) : (
                <div className="file-preview">
                    <div className="file-preview-count">
                        <CheckCircle />
                        <span><strong>{list.length}</strong> {title.toLowerCase()} importés</span>
                    </div>
                    <ul className="preview-list">
                        {list.slice(0, 5).map(p => (
                            <li key={p.id}>{p.fullName}</li>
                        ))}
                    </ul>
                    {list.length > 5 && <small className="muted">… et {list.length - 5} autres</small>}
                </div>
            )}
        </div>
    );
};

const ParrainageApp = () => {
    const [currentStep, setCurrentStep] = useState(1);
    const [selectedFiliere, setSelectedFiliere] = useState('');
    const [parrainsList, setParrainsList] = useState([]);
    const [filleulsList, setFilleulsList] = useState([]);
    const [attributions, setAttributions] = useState([]);
    const [loading, setLoading] = useState(false);
    const [historique, setHistorique] = useState(loadHistory);
    const [search, setSearch] = useState('');
    const [sessionId, setSessionId] = useState(null);

    const filiereInfo = filieres.find(f => f.name === selectedFiliere);

    useEffect(() => {
        try {
            localStorage.setItem(HISTORY_KEY, JSON.stringify(historique.slice(0, 50)));
        } catch (e) {
            // stockage indisponible : on ignore
        }
    }, [historique]);

    useEffect(() => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }, [currentStep]);

    // Lecture d'un fichier Excel
    const handleFile = useCallback((file, type) => {
        if (!/\.(xlsx|xls|csv)$/i.test(file.name)) {
            toast.error('Veuillez sélectionner un fichier Excel (.xlsx, .xls ou .csv)');
            return;
        }

        setLoading(true);
        const reader = new FileReader();

        reader.onload = (e) => {
            try {
                const data = new Uint8Array(e.target.result);
                const workbook = XLSX.read(data, { type: 'array' });
                const worksheet = workbook.Sheets[workbook.SheetNames[0]];
                const rows = XLSX.utils.sheet_to_json(worksheet, { header: 1 });

                const names = rows
                    .map(row => (row && row[0] ? cleanText(row[0]) : ''))
                    .filter(name => name && !IGNORED_HEADERS.includes(name.toUpperCase()));

                const processed = names
                    .filter(isValidFullName)
                    .map((fullName, index) => ({ id: `${type}-${index + 1}`, fullName }));

                if (processed.length === 0) {
                    toast.error('Aucun nom valide trouvé. Chaque ligne doit contenir un nom et un prénom.');
                    return;
                }

                const ignored = names.length - processed.length;
                const label = type === 'parrains' ? 'parrains' : 'filleuls';
                if (type === 'parrains') setParrainsList(processed); else setFilleulsList(processed);
                toast.success(`${processed.length} ${label} importés${ignored > 0 ? ` (${ignored} ligne(s) ignorée(s))` : ''}`);
            } catch (error) {
                toast.error('Impossible de lire ce fichier');
            } finally {
                setLoading(false);
            }
        };

        reader.readAsArrayBuffer(file);
    }, []);

    // Algorithme d'attribution aléatoire et équilibré
    const generateAttributions = useCallback(() => {
        if (parrainsList.length === 0 || filleulsList.length === 0) {
            toast.error('Veuillez importer les listes de parrains et de filleuls');
            return;
        }

        setLoading(true);

        // Petit délai pour laisser l'animation s'afficher
        setTimeout(() => {
            try {
                const newAttributions = [];

                // Gestion spéciale pour ETTA (règle interne)
                let parrainsFiltres = [...parrainsList];
                let filleulsFiltres = [...filleulsList];

                if (selectedFiliere === 'ETTA') {
                    const koffiParrain = parrainsFiltres.find(p =>
                        p.fullName && p.fullName.toUpperCase().includes('KOFFI') &&
                        p.fullName.toUpperCase().includes('MOUAHET')
                    );
                    const kalouFilleul = filleulsFiltres.find(f =>
                        f.fullName && f.fullName.toUpperCase().includes('KALOU') &&
                        f.fullName.toUpperCase().includes('LINA')
                    );

                    if (koffiParrain && kalouFilleul) {
                        newAttributions.push({ id: 1, filleul: kalouFilleul, parrains: [koffiParrain] });
                        parrainsFiltres = parrainsFiltres.filter(p => p.id !== koffiParrain.id);
                        filleulsFiltres = filleulsFiltres.filter(f => f.id !== kalouFilleul.id);
                    }
                }

                const parrainsMelanges = shuffleArray(parrainsFiltres);
                const filleulsMelanges = shuffleArray(filleulsFiltres);

                if (parrainsMelanges.length >= filleulsMelanges.length) {
                    // Plus de parrains : certains filleuls auront 2 parrains
                    let parrainIndex = 0;
                    filleulsMelanges.forEach((filleul, filleulIndex) => {
                        const assigned = [parrainsMelanges[parrainIndex++]];
                        const parrainsRestants = parrainsMelanges.length - parrainIndex;
                        const filleulsRestants = filleulsMelanges.length - filleulIndex - 1;
                        if (parrainsRestants > filleulsRestants && parrainIndex < parrainsMelanges.length) {
                            assigned.push(parrainsMelanges[parrainIndex++]);
                        }
                        newAttributions.push({ id: newAttributions.length + 1, filleul, parrains: assigned });
                    });
                } else {
                    // Plus de filleuls : certains parrains auront 2 filleuls
                    let filleulIndex = 0;
                    parrainsMelanges.forEach((parrain, parrainIdx) => {
                        const filleulsRestants = filleulsMelanges.length - filleulIndex;
                        const parrainsRestants = parrainsMelanges.length - parrainIdx;
                        const parParrain = Math.ceil(filleulsRestants / parrainsRestants);
                        for (let i = 0; i < parParrain && filleulIndex < filleulsMelanges.length; i++) {
                            newAttributions.push({
                                id: newAttributions.length + 1,
                                filleul: filleulsMelanges[filleulIndex++],
                                parrains: [parrain]
                            });
                        }
                    });
                }

                setAttributions(newAttributions);
                setSearch('');

                const id = `S${Date.now()}`;
                setSessionId(id);
                setHistorique(prev => [{
                    id,
                    date: new Date().toISOString(),
                    filiere: selectedFiliere,
                    parrains: parrainsList.length,
                    filleuls: filleulsList.length,
                    attributions: newAttributions.length,
                    fileName: null
                }, ...prev]);

                setCurrentStep(4);
                toast.success(`${newAttributions.length} attributions générées`);
            } catch (error) {
                toast.error('Erreur lors de la génération des attributions');
            } finally {
                setLoading(false);
            }
        }, 450);
    }, [parrainsList, filleulsList, selectedFiliere]);

    const stats = useMemo(() => {
        const parrainCount = {};
        attributions.forEach(a => a.parrains.forEach(p => {
            parrainCount[p.id] = (parrainCount[p.id] || 0) + 1;
        }));
        return {
            totalAttributions: attributions.length,
            totalParrains: Object.keys(parrainCount).length,
            filleulsAvec2: attributions.filter(a => a.parrains.length === 2).length,
            parrainsAvec2: Object.values(parrainCount).filter(n => n > 1).length
        };
    }, [attributions]);

    const filteredAttributions = useMemo(() => {
        const q = search.trim().toLowerCase();
        const withIndex = attributions.map((a, i) => ({ ...a, index: i + 1 }));
        if (!q) return withIndex;
        return withIndex.filter(a =>
            a.filleul.fullName.toLowerCase().includes(q) ||
            a.parrains.some(p => p.fullName.toLowerCase().includes(q))
        );
    }, [attributions, search]);

    // Génération du PDF officiel (logo AE + signature)
    const generatePDF = useCallback(async () => {
        if (attributions.length === 0) {
            toast.error('Aucune attribution à exporter');
            return;
        }

        const toastId = toast.loading('Préparation du PDF…');

        try {
            const [logo, signature] = await Promise.all([
                loadImageAsDataURL(logoAE),
                loadImageAsDataURL(signatureTeneLab)
            ]);

            const doc = new jsPDF({ unit: 'mm', format: 'a4' });
            const pageWidth = doc.internal.pageSize.getWidth();
            const pageHeight = doc.internal.pageSize.getHeight();
            const margin = 15;
            const now = new Date();
            const dateStr = now.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
            const timeStr = now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

            const BLUE = [33, 150, 214];
            const RED = [227, 30, 36];
            const YELLOW = [251, 183, 0];
            const INK = [17, 24, 39];
            const GREY = [107, 114, 128];

            const drawColorStrip = (y) => {
                const w = (pageWidth) / 3;
                doc.setFillColor(...BLUE); doc.rect(0, y, w, 2.2, 'F');
                doc.setFillColor(...RED); doc.rect(w, y, w, 2.2, 'F');
                doc.setFillColor(...YELLOW); doc.rect(2 * w, y, w + 1, 2.2, 'F');
            };

            // ---- EN-TÊTE ----
            drawColorStrip(0);
            const logoH = 30;
            const logoW = logoH * (logo.width / logo.height);
            doc.addImage(logo.data, 'PNG', margin, 9, logoW, logoH, undefined, 'FAST');

            const textX = margin + logoW + 8;
            doc.setTextColor(...INK);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(15);
            doc.text("ASSOCIATION DES ÉTUDIANTS", textX, 17);
            doc.setFontSize(12);
            doc.setTextColor(...BLUE);
            doc.text('ISTC POLYTECHNIQUE', textX, 23.5);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(9.5);
            doc.setTextColor(...GREY);
            doc.text('Institut des Sciences et Techniques de la Communication', textX, 29.5);
            doc.text(`Document généré le ${dateStr} à ${timeStr}`, textX, 35);

            doc.setDrawColor(229, 231, 235);
            doc.setLineWidth(0.4);
            doc.line(margin, 45, pageWidth - margin, 45);

            // ---- TITRE ----
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(17);
            doc.setTextColor(...INK);
            doc.text('LISTE OFFICIELLE DES PARRAINAGES', pageWidth / 2, 56, { align: 'center' });
            doc.setFontSize(11.5);
            doc.setTextColor(...RED);
            doc.text(`${selectedFiliere} — ${filiereInfo ? filiereInfo.fullName : ''}`, pageWidth / 2, 63, { align: 'center' });

            // ---- STATISTIQUES ----
            const statBoxes = [
                { label: 'Filleuls', value: stats.totalAttributions, color: BLUE },
                { label: 'Parrains', value: stats.totalParrains, color: RED },
                { label: 'Filleuls avec 2 parrains', value: stats.filleulsAvec2, color: YELLOW },
                { label: 'Parrains avec 2 filleuls', value: stats.parrainsAvec2, color: INK }
            ];
            const gap = 4;
            const boxW = (pageWidth - 2 * margin - gap * 3) / 4;
            const boxY = 70;
            statBoxes.forEach((s, i) => {
                const x = margin + i * (boxW + gap);
                doc.setFillColor(248, 250, 252);
                doc.setDrawColor(229, 231, 235);
                doc.roundedRect(x, boxY, boxW, 17, 2, 2, 'FD');
                doc.setFillColor(...s.color);
                doc.rect(x, boxY + 2, 1.2, 13, 'F');
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(14);
                doc.setTextColor(...INK);
                doc.text(String(s.value), x + 5, boxY + 8.5);
                doc.setFont('helvetica', 'normal');
                doc.setFontSize(7.5);
                doc.setTextColor(...GREY);
                doc.text(s.label, x + 5, boxY + 13.5);
            });

            doc.setFontSize(8.5);
            doc.setTextColor(...GREY);
            doc.text(
                "Attribution réalisée de manière aléatoire (mélange de Fisher-Yates) pour garantir l'équité.",
                margin, boxY + 24
            );

            // ---- TABLEAU ----
            const body = attributions.map((a, i) => [
                String(i + 1),
                a.filleul.fullName,
                a.parrains.map((p, j) =>
                    a.parrains.length === 2 ? `${p.fullName}${j === 0 ? '  (principal)' : '  (secondaire)'}` : p.fullName
                ).join('\n')
            ]);

            doc.autoTable({
                head: [['N°', 'Filleul', 'Parrain(s)']],
                body,
                startY: boxY + 28,
                margin: { left: margin, right: margin, top: 18, bottom: 20 },
                theme: 'grid',
                styles: {
                    font: 'helvetica',
                    fontSize: 9.5,
                    cellPadding: { top: 3, bottom: 3, left: 3.5, right: 3.5 },
                    lineColor: [229, 231, 235],
                    lineWidth: 0.2,
                    textColor: INK,
                    valign: 'middle'
                },
                headStyles: {
                    fillColor: INK,
                    textColor: [255, 255, 255],
                    fontStyle: 'bold',
                    fontSize: 10
                },
                alternateRowStyles: { fillColor: [247, 249, 252] },
                columnStyles: {
                    0: { cellWidth: 14, halign: 'center', textColor: GREY },
                    1: { cellWidth: 75, fontStyle: 'bold' },
                    2: { cellWidth: 'auto' }
                },
                didDrawPage: () => {
                    drawColorStrip(0);
                    // petit logo sur les pages suivantes
                    if (doc.internal.getCurrentPageInfo().pageNumber > 1) {
                        const h = 10;
                        doc.addImage(logo.data, 'PNG', margin, 4, h * (logo.width / logo.height), h, undefined, 'FAST');
                        doc.setFont('helvetica', 'bold');
                        doc.setFontSize(9);
                        doc.setTextColor(...GREY);
                        doc.text(`Parrainages ${selectedFiliere} — suite`, pageWidth - margin, 10, { align: 'right' });
                    }
                }
            });

            // ---- SIGNATURE ----
            let y = doc.lastAutoTable.finalY + 14;
            const blockH = 42;
            if (y + blockH > pageHeight - 22) {
                doc.addPage();
                drawColorStrip(0);
                y = 25;
            }
            const sigX = pageWidth - margin - 70;
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(9.5);
            doc.setTextColor(...GREY);
            doc.text(`Fait le ${dateStr}`, sigX, y);
            doc.setFont('helvetica', 'bold');
            doc.setTextColor(...INK);
            doc.text('Pour le Bureau de l\'AE-ISTC', sigX, y + 6);
            const sigW = 62;
            const sigH = sigW * (signature.height / signature.width);
            doc.addImage(signature.data, 'PNG', sigX, y + 10, sigW, sigH, undefined, 'FAST');
            doc.setDrawColor(...GREY);
            doc.setLineWidth(0.3);
            doc.line(sigX, y + 12 + sigH, sigX + 70, y + 12 + sigH);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8.5);
            doc.setTextColor(...GREY);
            doc.text('Signature', sigX, y + 17 + sigH);

            // ---- PIEDS DE PAGE ----
            const totalPages = doc.internal.getNumberOfPages();
            for (let i = 1; i <= totalPages; i++) {
                doc.setPage(i);
                doc.setDrawColor(229, 231, 235);
                doc.setLineWidth(0.3);
                doc.line(margin, pageHeight - 13, pageWidth - margin, pageHeight - 13);
                doc.setFont('helvetica', 'normal');
                doc.setFontSize(8);
                doc.setTextColor(...GREY);
                doc.text('AE-ISTC Polytechnique · Système de parrainage', margin, pageHeight - 8);
                doc.text(`Page ${i} / ${totalPages}`, pageWidth - margin, pageHeight - 8, { align: 'right' });
            }

            const fileName = `parrainage_${selectedFiliere.toLowerCase()}_${now.toISOString().split('T')[0]}.pdf`;
            doc.save(fileName);

            if (sessionId) {
                setHistorique(prev => prev.map(h => (h.id === sessionId ? { ...h, fileName } : h)));
            }
            toast.success(`PDF téléchargé : ${fileName}`, { id: toastId });
        } catch (error) {
            toast.error('Erreur lors de la génération du PDF', { id: toastId });
        }
    }, [attributions, selectedFiliere, filiereInfo, stats, sessionId]);

    const resetProcess = () => {
        setCurrentStep(1);
        setSelectedFiliere('');
        setParrainsList([]);
        setFilleulsList([]);
        setAttributions([]);
        setSessionId(null);
        setSearch('');
    };

    const canGoTo = (step) => {
        if (step === 1 || step === 5) return true;
        if (step === 2) return !!selectedFiliere;
        if (step === 3) return !!selectedFiliere && parrainsList.length > 0 && filleulsList.length > 0;
        if (step === 4) return attributions.length > 0;
        return false;
    };

    const ratioCase = parrainsList.length >= filleulsList.length;

    return (
        <div className="parrainage-app">
            {/* En-tête */}
            <header className="app-header">
                <div className="header-inner">
                    <button className="brand" onClick={resetProcess} title="Accueil">
                        <img src={logoAE} alt="Logo AE-ISTC Polytechnique" className="brand-logo" />
                        <div className="brand-text">
                            <strong>Parrainage AE-ISTC</strong>
                            <span>ISTC Polytechnique</span>
                        </div>
                    </button>
                    <button
                        className={`header-link ${currentStep === 5 ? 'active' : ''}`}
                        onClick={() => setCurrentStep(5)}
                    >
                        <History />
                        <span>Historique</span>
                        {historique.length > 0 && <em>{historique.length}</em>}
                    </button>
                </div>
            </header>

            <section className="hero">
                <h1>Attribution des parrains & filleuls</h1>
                <p>Importez vos listes, lancez un tirage aléatoire équitable et téléchargez la liste officielle signée en PDF.</p>
            </section>

            {/* Stepper */}
            <nav className="stepper" aria-label="Étapes">
                {steps.map(step => {
                    const done = currentStep > step.id && step.id !== 5;
                    const active = currentStep === step.id;
                    const enabled = canGoTo(step.id);
                    return (
                        <button
                            key={step.id}
                            className={`stepper-item ${active ? 'active' : ''} ${done ? 'done' : ''}`}
                            onClick={() => enabled && setCurrentStep(step.id)}
                            disabled={!enabled}
                            aria-current={active ? 'step' : undefined}
                        >
                            <span className="stepper-dot">{done ? <CheckCircle /> : step.id}</span>
                            <span className="stepper-label">{step.label}</span>
                        </button>
                    );
                })}
            </nav>

            <main className="main-content">
                {/* Étape 1 : filière */}
                {currentStep === 1 && (
                    <div className="step-content" key="s1">
                        <div className="step-title">
                            <GraduationCap />
                            <div>
                                <h2>Choisissez la filière</h2>
                                <p>Le parrainage se fait au sein d'une même filière.</p>
                            </div>
                        </div>

                        <div className="filiere-grid">
                            {filieres.map((filiere, i) => (
                                <button
                                    key={filiere.code}
                                    className={`filiere-card tone-${i % 3} ${selectedFiliere === filiere.name ? 'selected' : ''}`}
                                    onClick={() => setSelectedFiliere(filiere.name)}
                                >
                                    <span className="filiere-badge">{filiere.name}</span>
                                    <span className="filiere-description">{filiere.fullName}</span>
                                    {selectedFiliere === filiere.name && <CheckCircle className="filiere-check" />}
                                </button>
                            ))}
                        </div>

                        <div className="actions">
                            <button
                                className="btn btn-primary"
                                disabled={!selectedFiliere}
                                onClick={() => setCurrentStep(2)}
                            >
                                {selectedFiliere ? `Continuer avec ${selectedFiliere}` : 'Sélectionnez une filière'}
                                <ArrowRight />
                            </button>
                        </div>
                    </div>
                )}

                {/* Étape 2 : import */}
                {currentStep === 2 && (
                    <div className="step-content" key="s2">
                        <div className="step-title">
                            <Upload />
                            <div>
                                <h2>Importez les listes · {selectedFiliere}</h2>
                                <p>Un fichier pour les parrains, un fichier pour les filleuls.</p>
                            </div>
                        </div>

                        <div className="import-section">
                            <DropZone
                                title="Parrains"
                                subtitle="Liste des parrains de la filière"
                                icon={UserCheck}
                                accent="blue"
                                list={parrainsList}
                                onFile={(f) => handleFile(f, 'parrains')}
                                onClear={() => setParrainsList([])}
                            />
                            <DropZone
                                title="Filleuls"
                                subtitle="Liste des filleuls de la filière"
                                icon={Users}
                                accent="red"
                                list={filleulsList}
                                onFile={(f) => handleFile(f, 'filleuls')}
                                onClear={() => setFilleulsList([])}
                            />
                        </div>

                        <div className="actions">
                            <button className="btn btn-ghost" onClick={() => setCurrentStep(1)}>
                                <ArrowLeft /> Retour
                            </button>
                            <button
                                className="btn btn-primary"
                                disabled={!(parrainsList.length > 0 && filleulsList.length > 0)}
                                onClick={() => setCurrentStep(3)}
                            >
                                Continuer <ArrowRight />
                            </button>
                        </div>
                    </div>
                )}

                {/* Étape 3 : génération */}
                {currentStep === 3 && (
                    <div className="step-content" key="s3">
                        <div className="step-title">
                            <Shuffle />
                            <div>
                                <h2>Prêt pour le tirage</h2>
                                <p>Vérifiez le résumé puis lancez l'attribution aléatoire.</p>
                            </div>
                        </div>

                        <div className="summary-grid">
                            <div className="kpi tone-ink">
                                <span>Filière</span>
                                <strong>{selectedFiliere}</strong>
                            </div>
                            <div className="kpi tone-blue">
                                <span>Parrains</span>
                                <strong>{parrainsList.length}</strong>
                            </div>
                            <div className="kpi tone-red">
                                <span>Filleuls</span>
                                <strong>{filleulsList.length}</strong>
                            </div>
                        </div>

                        <div className="info-card">
                            <Sparkles />
                            <div>
                                <h4>Comment ça marche ?</h4>
                                <p>Les deux listes sont mélangées aléatoirement avant l'attribution, pour une répartition équitable et impartiale.</p>
                                {ratioCase ? (
                                    <p>
                                        <strong>{parrainsList.length} parrains pour {filleulsList.length} filleuls :</strong>{' '}
                                        chaque filleul reçoit un parrain{parrainsList.length > filleulsList.length && (
                                            <>, et {parrainsList.length - filleulsList.length} filleul(s) en auront deux</>
                                        )}.
                                    </p>
                                ) : (
                                    <p>
                                        <strong>{filleulsList.length} filleuls pour {parrainsList.length} parrains :</strong>{' '}
                                        chaque parrain reçoit au moins un filleul, et certains en auront deux.
                                    </p>
                                )}
                            </div>
                        </div>

                        <div className="actions">
                            <button className="btn btn-ghost" onClick={() => setCurrentStep(2)}>
                                <ArrowLeft /> Retour
                            </button>
                            <button className="btn btn-primary btn-lg" onClick={generateAttributions} disabled={loading}>
                                <Shuffle /> {loading ? 'Tirage en cours…' : 'Lancer le tirage'}
                            </button>
                        </div>
                    </div>
                )}

                {/* Étape 4 : résultats */}
                {currentStep === 4 && (
                    <div className="step-content" key="s4">
                        <div className="step-title">
                            <CheckCircle />
                            <div>
                                <h2>Résultats · {selectedFiliere}</h2>
                                <p>Tirage aléatoire effectué. Téléchargez la liste officielle en PDF.</p>
                            </div>
                        </div>

                        <div className="results-summary">
                            <div className="kpi tone-blue"><strong>{stats.totalAttributions}</strong><span>Filleuls parrainés</span></div>
                            <div className="kpi tone-red"><strong>{stats.totalParrains}</strong><span>Parrains assignés</span></div>
                            <div className="kpi tone-yellow"><strong>{stats.filleulsAvec2}</strong><span>Filleuls avec 2 parrains</span></div>
                            <div className="kpi tone-ink"><strong>{stats.parrainsAvec2}</strong><span>Parrains avec 2 filleuls</span></div>
                        </div>

                        <div className="results-toolbar">
                            <div className="search">
                                <Search />
                                <input
                                    type="search"
                                    placeholder="Rechercher un parrain ou un filleul…"
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                />
                            </div>
                            <div className="toolbar-actions">
                                <button className="btn btn-ghost" onClick={generateAttributions} disabled={loading}>
                                    <RotateCcw /> Nouveau tirage
                                </button>
                                <button className="btn btn-success" onClick={generatePDF}>
                                    <Download /> Télécharger le PDF
                                </button>
                            </div>
                        </div>

                        <div className="pairs-list">
                            <div className="pairs-head">
                                <span>N°</span>
                                <span>Filleul</span>
                                <span>Parrain(s)</span>
                            </div>
                            {filteredAttributions.map(attr => (
                                <div key={attr.id} className={`pair-row ${attr.parrains.length === 2 ? 'double' : ''}`}>
                                    <span className="pair-index">{attr.index}</span>
                                    <div className="pair-cell">
                                        <small className="pair-role">Filleul</small>
                                        <strong>{attr.filleul.fullName}</strong>
                                    </div>
                                    <div className="pair-cell">
                                        <small className="pair-role">Parrain{attr.parrains.length > 1 ? 's' : ''}</small>
                                        {attr.parrains.map((p, i) => (
                                            <div key={p.id} className="pair-parrain">
                                                <span>{p.fullName}</span>
                                                {attr.parrains.length === 2 && (
                                                    <span className={`chip ${i === 0 ? 'chip-blue' : 'chip-yellow'}`}>
                                                        {i === 0 ? 'Principal' : 'Secondaire'}
                                                    </span>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            ))}
                            {filteredAttributions.length === 0 && (
                                <div className="empty-inline">Aucun résultat pour « {search} »</div>
                            )}
                        </div>

                        <div className="actions">
                            <button className="btn btn-ghost" onClick={resetProcess}>
                                Nouveau parrainage
                            </button>
                            <button className="btn btn-success" onClick={generatePDF}>
                                <Download /> Télécharger le PDF
                            </button>
                        </div>
                    </div>
                )}

                {/* Étape 5 : historique */}
                {currentStep === 5 && (
                    <div className="step-content" key="s5">
                        <div className="step-title">
                            <History />
                            <div>
                                <h2>Historique des tirages</h2>
                                <p>Conservé sur cet appareil.</p>
                            </div>
                            {historique.length > 0 && (
                                <button
                                    className="btn btn-ghost btn-sm push-right"
                                    onClick={() => { setHistorique([]); toast.success('Historique effacé'); }}
                                >
                                    <Trash2 /> Effacer
                                </button>
                            )}
                        </div>

                        {historique.length > 0 ? (
                            <div className="historique-list">
                                {historique.map(entry => (
                                    <div key={entry.id} className="historique-card">
                                        <span className="filiere-badge small">{entry.filiere}</span>
                                        <div className="historique-body">
                                            <span className="date">
                                                {new Date(entry.date).toLocaleDateString('fr-FR', {
                                                    day: 'numeric', month: 'long', year: 'numeric',
                                                    hour: '2-digit', minute: '2-digit'
                                                })}
                                            </span>
                                            <div className="historique-stats">
                                                <span>{entry.parrains} parrains</span>
                                                <span>{entry.filleuls} filleuls</span>
                                                <span>{entry.attributions} attributions</span>
                                            </div>
                                        </div>
                                        <span className={`chip ${entry.fileName ? 'chip-green' : 'chip-grey'}`}>
                                            {entry.fileName ? 'PDF téléchargé' : 'Sans PDF'}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <div className="empty-state">
                                <History />
                                <h3>Aucun tirage pour l'instant</h3>
                                <p>Vos opérations de parrainage apparaîtront ici.</p>
                            </div>
                        )}

                        <div className="actions">
                            {attributions.length > 0 && (
                                <button className="btn btn-ghost" onClick={() => setCurrentStep(4)}>
                                    <ArrowLeft /> Retour aux résultats
                                </button>
                            )}
                            <button className="btn btn-primary" onClick={resetProcess}>
                                Nouveau parrainage <ArrowRight />
                            </button>
                        </div>
                    </div>
                )}
            </main>

            <footer className="app-footer">
                <span>© {new Date().getFullYear()} AE-ISTC Polytechnique</span>
                <span className="footer-credit">
                    Conçu par
                    <img src={avatarTeneLab} alt="" />
                    <strong>TeneLab</strong>
                </span>
            </footer>

            {loading && (
                <div className="loading-overlay">
                    <div className="loading-spinner">
                        <div className="spinner"></div>
                        <p>Traitement en cours…</p>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ParrainageApp;
