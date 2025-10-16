import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Pause } from 'lucide-react';

// Types pour les éléments du jeu
interface Target {
  id: number;
  x: number;
  y: number;
  isVisible: boolean;
}
interface Obstacle {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  type: 'box' | 'wall' | 'barrier';
}
interface Explosion {
  id: number;
  x: number;
  y: number;
  size: number;
}
interface Hotspot {
  x: number;
  y: number;
  width: number;
  height: number;
  name?: string;
}
const VeliranoGame: React.FC = () => {
  // États du jeu
  const [gameState, setGameState] = useState<'menu' | 'playing' | 'gameOver'>('menu');
  const [score, setScore] = useState(0);
  const [bestScore, setBestScore] = useState(() => {
    const saved = localStorage.getItem('velirano-best-score');
    return saved ? parseInt(saved, 10) : 0;
  });
  const [timeLeft, setTimeLeft] = useState(60);
  const [isNewRecord, setIsNewRecord] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);
  const [obstacles, setObstacles] = useState<Obstacle[]>([]);
  const [explosions, setExplosions] = useState<Explosion[]>([]);
  const [mousePosition, setMousePosition] = useState({
    x: 0,
    y: 0
  });
  const [isOptionsOpen, setIsOptionsOpen] = useState(false);
  const [isQuitOpen, setIsQuitOpen] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isPauseMenuOpen, setIsPauseMenuOpen] = useState(false);

  // Références pour les timers et audio
  const gameTimerRef = useRef<NodeJS.Timeout | null>(null);
  const targetTimerRef = useRef<NodeJS.Timeout | null>(null);
  const gameAreaRef = useRef<HTMLDivElement>(null);

  // Dimensions du jeu
  const GAME_WIDTH = 1200;
  const GAME_HEIGHT = 800;
  const TARGET_SIZE = 80;
  // Zones de spawn et échelle
  const SKY_LIMIT_Y = 260; // pas de cibles au ciel/hauts pylônes
  const GROUND_DOUBLE_THRESHOLD_Y = 540; // proche des PNJ = taille x2

  // Zones de spawn prédéfinies (issues des cercles bleus)
  const HOTSPOTS: Hotspot[] = [
    { x: 60, y: 600, width: 120, height: 100, name: 'Escalier gauche' },
    { x: 180, y: 570, width: 110, height: 120, name: 'Devant maison gauche' },
    { x: 240, y: 320, width: 80, height: 120, name: 'Fenêtre étage gauche' },
    { x: 200, y: 260, width: 160, height: 80, name: 'Toit maison gauche' },
    { x: 300, y: 670, width: 140, height: 90, name: 'Sol gauche' },
    { x: 430, y: 320, width: 80, height: 150, name: 'Lampadaire' },
    { x: 520, y: 460, width: 90, height: 150, name: 'Cabane/porte' },
    { x: 420, y: 610, width: 140, height: 90, name: 'Enfants' },
    { x: 690, y: 570, width: 120, height: 120, name: 'Soldats' },
    { x: 760, y: 500, width: 90, height: 90, name: 'Guichet police' },
    { x: 860, y: 520, width: 150, height: 200, name: 'Porte bâtiment droit' },
    { x: 950, y: 380, width: 90, height: 120, name: 'Arbre 1' },
    { x: 1080, y: 360, width: 100, height: 120, name: 'Arbre 2' },
    { x: 950, y: 670, width: 140, height: 80, name: 'Sol droite 1' },
    { x: 1100, y: 660, width: 90, height: 80, name: 'Sol droite 2' },
  ];
  
  // Zones interdites: PNJ et murs/portes
  const FORBIDDEN_HOTSPOT_NAMES = new Set<string>([
    'Enfants',
    'Soldats',
    'Devant maison gauche',
    'Fenêtre étage gauche',
    'Toit maison gauche',
    'Cabane/porte',
    'Guichet police',
    'Porte bâtiment droit',
  ]);
  const ALLOWED_HOTSPOTS: Hotspot[] = HOTSPOTS.filter(h => !h.name || !FORBIDDEN_HOTSPOT_NAMES.has(h.name));

  // Génération de nouvelle cible
  const generateNewTarget = useCallback(() => {
    // Choisir un hotspot aléatoire parmi les zones autorisées (hors PNJ et murs)
    const pool = ALLOWED_HOTSPOTS.length ? ALLOWED_HOTSPOTS : HOTSPOTS;
    const hs = pool[Math.floor(Math.random() * pool.length)];

    // Échantillonner une position de base pour déterminer la taille (règle profondeur inchangée)
    const baseY = hs.y + Math.random() * Math.max(1, hs.height - TARGET_SIZE);
    let size = baseY >= GROUND_DOUBLE_THRESHOLD_Y ? TARGET_SIZE * 2 : TARGET_SIZE;

    // Maintenant, échantillonner une position finale dans le hotspot en respectant la taille
    const y = hs.y + Math.random() * Math.max(1, hs.height - size);
    const x = hs.x + Math.random() * Math.max(1, hs.width - size);

    // Clamp aux limites de l'aire de jeu
    const clampedX = Math.min(Math.max(0, x), GAME_WIDTH - size);
    const clampedY = Math.min(Math.max(0, y), GAME_HEIGHT - size);

    const newTarget: Target = {
      id: Date.now(),
      x: clampedX,
      y: clampedY,
      isVisible: true,
    };
    setTarget(newTarget);

    // Cible visible pendant 3 secondes, puis générer une nouvelle après un court délai
    targetTimerRef.current = setTimeout(() => {
      setTarget(null);
      // Générer une nouvelle cible après 500ms
      targetTimerRef.current = setTimeout(() => {
        generateNewTarget();
      }, 500);
    }, 3000);
  }, []);

  // Gestion du mouvement de la souris
  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (gameAreaRef.current) {
      const rect = gameAreaRef.current.getBoundingClientRect();
      setMousePosition({
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
      });
    }
  }, []);

  // Gestion du tir
  const handleShoot = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (gameState !== 'playing' || isPaused) return;
    const rect = gameAreaRef.current?.getBoundingClientRect();
    if (!rect) return;
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;

    // Son de tir (effet audio simple)
    playShootSound();

    // Vérifier si la cible est touchée
    if (target && target.isVisible) {
      const currentSize = target.y >= GROUND_DOUBLE_THRESHOLD_Y ? TARGET_SIZE * 2 : TARGET_SIZE;
      const targetCenterX = target.x + currentSize / 2;
      const targetCenterY = target.y + currentSize / 2;
      const distance = Math.hypot(clickX - targetCenterX, clickY - targetCenterY);
      if (distance <= currentSize / 2) {
        // Touché !
        setScore(prev => prev + 1);
        setTarget(null);

        // Ajouter effet d'explosion avec sprite
        const explosion: Explosion = {
          id: Date.now(),
          x: targetCenterX,
          y: targetCenterY,
          size: Math.round(currentSize * 1.6)
        };
        setExplosions(prev => [...prev, explosion]);

        // Retirer l'explosion après l'animation
        setTimeout(() => {
          setExplosions(prev => prev.filter(exp => exp.id !== explosion.id));
        }, 900);
        playHitSound();
        
        // Générer une nouvelle cible immédiatement après un hit
        setTimeout(() => {
          generateNewTarget();
        }, 500);
      }
    }
  }, [gameState, target, isPaused]);

  // Références audio
  const shootSoundRef = useRef<HTMLAudioElement | null>(null);
  const explosionSoundRef = useRef<HTMLAudioElement | null>(null);
  const gameOverSoundRef = useRef<HTMLAudioElement | null>(null);
  const victorySoundRef = useRef<HTMLAudioElement | null>(null);
  const bgMusicRef = useRef<HTMLAudioElement | null>(null);

  // Initialiser les sons
  useEffect(() => {
    shootSoundRef.current = new Audio('/sounds/shoot.mp3');
    explosionSoundRef.current = new Audio('/sounds/explosion.mp3');
    gameOverSoundRef.current = new Audio('/sounds/gameover.mp3');
    victorySoundRef.current = new Audio('/sounds/victory.mp3');
    bgMusicRef.current = new Audio('/sounds/background.mp3');
    
    if (shootSoundRef.current) shootSoundRef.current.volume = 0.3;
    if (explosionSoundRef.current) explosionSoundRef.current.volume = 0.4;
    if (gameOverSoundRef.current) gameOverSoundRef.current.volume = 0.5;
    if (victorySoundRef.current) victorySoundRef.current.volume = 0.6;
    if (bgMusicRef.current) {
      bgMusicRef.current.volume = 0.2;
      bgMusicRef.current.loop = true;
    }
  }, []);

  // Effets sonores
  const playShootSound = () => {
    if (shootSoundRef.current) {
      shootSoundRef.current.currentTime = 0;
      shootSoundRef.current.play().catch(() => {});
    }
  };
  
  const playHitSound = () => {
    if (explosionSoundRef.current) {
      explosionSoundRef.current.currentTime = 0;
      explosionSoundRef.current.play().catch(() => {});
    }
  };

  const playGameOverSound = () => {
    if (gameOverSoundRef.current) {
      gameOverSoundRef.current.currentTime = 0;
      gameOverSoundRef.current.play().catch(() => {});
    }
  };

  const playVictorySound = () => {
    if (victorySoundRef.current) {
      victorySoundRef.current.currentTime = 0;
      victorySoundRef.current.play().catch(() => {});
    }
  };

  const playBackgroundMusic = () => {
    if (bgMusicRef.current) {
      bgMusicRef.current.play().catch(() => {});
    }
  };

  const stopBackgroundMusic = () => {
    if (bgMusicRef.current) {
      bgMusicRef.current.pause();
      bgMusicRef.current.currentTime = 0;
    }
  };

  // Démarrer le jeu
  const startGame = () => {
    setGameState('playing');
    setScore(0);
    setTimeLeft(60);
    setTarget(null);
    setExplosions([]);

    // Démarrer la musique de fond
    playBackgroundMusic();

    // Timer principal du jeu (60 secondes)
    gameTimerRef.current = setInterval(() => {
      setTimeLeft(prev => {
        if (prev <= 1) {
          endGame();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    // Générer la première cible immédiatement
    generateNewTarget();
  };

  // Terminer le jeu
  const endGame = () => {
    setGameState('gameOver');
    setTarget(null);
    setIsPaused(false);
    
    // Vérifier si nouveau record
    const newRecord = score > bestScore;
    setIsNewRecord(newRecord);
    
    if (newRecord) {
      setBestScore(score);
      localStorage.setItem('velirano-best-score', score.toString());
    }
    
    // Arrêter la musique et jouer le son approprié
    stopBackgroundMusic();
    if (newRecord) {
      playVictorySound();
    } else {
      playGameOverSound();
    }
    
    if (gameTimerRef.current) {
      clearInterval(gameTimerRef.current);
      gameTimerRef.current = null;
    }
    if (targetTimerRef.current) {
      clearTimeout(targetTimerRef.current);
      targetTimerRef.current = null;
    }
  };

  // Mettre en pause
  const pauseGame = () => {
    setIsPaused(true);
    setIsPauseMenuOpen(true);
    stopBackgroundMusic();
    
    if (gameTimerRef.current) {
      clearInterval(gameTimerRef.current);
      gameTimerRef.current = null;
    }
    if (targetTimerRef.current) {
      clearTimeout(targetTimerRef.current);
      targetTimerRef.current = null;
    }
  };

  // Reprendre le jeu
  const resumeGame = () => {
    setIsPaused(false);
    setIsPauseMenuOpen(false);
    
    // Reprendre la musique
    playBackgroundMusic();
    
    // Redémarrer le timer principal
    gameTimerRef.current = setInterval(() => {
      setTimeLeft(prev => {
        if (prev <= 1) {
          endGame();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    // Générer une nouvelle cible immédiatement
    generateNewTarget();
  };

  // Nettoyage des timers à la destruction du composant
  useEffect(() => {
    return () => {
      if (gameTimerRef.current) clearInterval(gameTimerRef.current);
      if (targetTimerRef.current) clearTimeout(targetTimerRef.current);
    };
  }, []);
  useEffect(() => {
    if (gameState === 'menu') {
      document.title = 'Velirano – Menu';
    } else if (gameState === 'playing') {
      document.title = 'Velirano – En jeu';
    } else {
      document.title = 'Velirano – Fin de partie';
    }
  }, [gameState]);

  // Composant Viseur personnalisé
  const Crosshair: React.FC<{
    x: number;
    y: number;
  }> = ({
    x,
    y
  }) => <div className="absolute pointer-events-none z-50 animate-crosshair-pulse" style={{
    left: x - 15,
    top: y - 15,
    width: 30,
    height: 30
  }}>
      <svg width="30" height="30" viewBox="0 0 30 30" className="text-game-crosshair">
        <circle cx="15" cy="15" r="12" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.8" />
        <circle cx="15" cy="15" r="2" fill="currentColor" opacity="0.9" />
        <line x1="15" y1="3" x2="15" y2="7" stroke="currentColor" strokeWidth="1.5" />
        <line x1="15" y1="23" x2="15" y2="27" stroke="currentColor" strokeWidth="1.5" />
        <line x1="3" y1="15" x2="7" y2="15" stroke="currentColor" strokeWidth="1.5" />
        <line x1="23" y1="15" x2="27" y2="15" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    </div>;

  // Interface selon l'état du jeu
  if (gameState === 'menu') {
    return <div className="relative min-h-screen overflow-hidden">
        <div className="absolute inset-0 bg-cover bg-center" style={{
        backgroundImage: 'url(/uploads/280f76f0-82b6-43b6-9fba-69335db242f2.png)',
        backgroundPosition: 'center',
        backgroundSize: 'cover'
      }} aria-hidden="true" />
        <div className="absolute inset-0 bg-gradient-to-b from-background/20 via-background/40 to-background/80" aria-hidden="true" />

        <main className="relative min-h-screen">
          <h1 className="sr-only">Velirano Cruz Madagascar - Menu</h1>
          <section className="absolute left-1/2 -translate-x-1/2 top-[62%] text-center">
            <div className="flex flex-wrap justify-center gap-3 animate-fade-in my-[250px]">
              <Button onClick={startGame} size="lg" variant="hero" aria-label="Jouer">
                JOUER
              </Button>
              
              <Button onClick={() => setIsQuitOpen(true)} size="lg" variant="hero" aria-label="Quitter">
                QUITTER
              </Button>
            </div>
          </section>
        </main>

        <Dialog open={isOptionsOpen} onOpenChange={setIsOptionsOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Options</DialogTitle>
              <DialogDescription>
                Les paramètres seront disponibles prochainement.
              </DialogDescription>
            </DialogHeader>
          </DialogContent>
        </Dialog>

        <Dialog open={isQuitOpen} onOpenChange={setIsQuitOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Quitter le jeu</DialogTitle>
              <DialogDescription>
                Dans un navigateur, vous pouvez fermer l'onglet pour quitter.
              </DialogDescription>
            </DialogHeader>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setIsQuitOpen(false)}>
                Annuler
              </Button>
              <Button onClick={() => {
              window.location.href = 'about:blank';
            }}>
                Quitter
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>;
  }
  if (gameState === 'gameOver') {
    return <div className="flex items-center justify-center min-h-screen bg-gradient-to-br from-background to-muted">
        <div className="text-center space-y-8 p-8 bg-card rounded-lg shadow-lg max-w-xl">
          {score === 0 ? <>
              <h1 className="sr-only">GAME OVER</h1>
              <img src="/uploads/3d9d53ad-5bbc-447d-acf9-dd6cb0587d02.png" alt="Game Over - aucun point" className="mx-auto w-[480px] max-w-full animate-fade-in select-none" />
            </> : <>
              {isNewRecord ? (
                <h1 className="text-4xl font-bold text-accent mb-2 animate-bounce">🏆 NOUVEAU RECORD ! 🏆</h1>
              ) : (
                <h1 className="text-3xl font-bold text-destructive mb-2">MISSION TERMINÉE</h1>
              )}
              <div className="text-6xl font-bold text-accent mb-4">{score}</div>
              {bestScore > 0 && (
                <div className="text-xl text-muted-foreground mb-2">
                  Meilleur score: {bestScore}
                </div>
              )}
              <p className="text-lg text-muted-foreground">
                {score >= 20 ? "Excellent tireur d'élite !" : score >= 10 ? "Bon travail, sniper !" : score >= 5 ? "Pas mal, continuez l'entraînement" : "Entraînez-vous encore !"}
              </p>
            </>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Button onClick={() => setGameState('menu')} size="lg" variant="hero" className="w-full" aria-label="Revenir à l'écran d'accueil">
              ACCUEIL
            </Button>
            <Button onClick={startGame} size="lg" variant="hero" className="w-full" aria-label="Rejouer">
              REJOUER
            </Button>
          </div>
        </div>
      </div>;
  }

  // Jeu en cours
  return <div className="relative min-h-screen overflow-hidden">
      <div className="absolute inset-0 bg-cover bg-center scale-105 blur-sm" style={{ backgroundImage: 'url(/uploads/2406b71f-8bbf-4ce3-9ae5-022d1f44db85.png)' }} aria-hidden="true" />
      <div className="absolute inset-0 bg-gradient-to-b from-background/70 to-background/90" aria-hidden="true" />
      <div className="relative flex items-center justify-center min-h-screen">
        {/* Zone de jeu principale */}
        <div ref={gameAreaRef} className="relative border-2 border-border rounded-lg overflow-hidden" style={{
        width: GAME_WIDTH,
        height: GAME_HEIGHT,
        backgroundImage: 'url(/uploads/2406b71f-8bbf-4ce3-9ae5-022d1f44db85.png)',
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
        cursor: isPaused ? 'default' : 'none'
      }} onMouseMove={handleMouseMove} onClick={handleShoot}>
          {/* Interface utilisateur */}
          <div className="absolute top-4 left-4 z-40">
            <div className="bg-accent text-accent-foreground px-3 py-2 rounded font-bold text-lg">
              Score: {score}
            </div>
          </div>
          
          <div className="absolute top-4 right-4 z-40">
            <div className="bg-primary text-primary-foreground px-3 py-2 rounded font-bold text-lg">
              {timeLeft}s
            </div>
          </div>

          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-40">
            <Button 
              onClick={pauseGame} 
              size="lg" 
              variant="secondary"
              className="gap-2"
              aria-label="Pause"
            >
              <Pause className="w-5 h-5" />
              PAUSE
            </Button>
          </div>

          {/* Overlay de pause */}
          {isPaused && (
            <div className="absolute inset-0 bg-background/60 z-35 animate-fade-in" />
          )}
          
          {/* Cible */}
          {target && target.isVisible && !isPaused && <img src="/uploads/7541f7bc-8a6d-448b-a842-2a82c9155857.png" alt="Cible" className="absolute animate-target-appear z-30 rounded-lg" style={{
          left: target.x,
          top: target.y,
          width: target.y >= GROUND_DOUBLE_THRESHOLD_Y ? TARGET_SIZE * 2 : TARGET_SIZE,
          height: target.y >= GROUND_DOUBLE_THRESHOLD_Y ? TARGET_SIZE * 2 : TARGET_SIZE
        }} />}
          
          {/* Explosions */}
          {explosions.map(explosion => <img key={explosion.id} src="/uploads/f3f13ebf-9b1b-4a26-9021-59b146ef07bc.png" alt="Explosion" className="absolute z-40 pointer-events-none animate-scale-in select-none" style={{
          left: explosion.x - explosion.size / 2,
          top: explosion.y - explosion.size / 2,
          width: explosion.size,
          height: explosion.size,
          objectFit: 'contain',
          mixBlendMode: 'screen'
        }} />)}
          
          {/* Viseur */}
          {!isPaused && <Crosshair x={mousePosition.x} y={mousePosition.y} />}
        </div>

        {/* Instructions */}
        <div className="absolute bottom-2 left-1/2 -translate-x-1/2 z-10 bg-background/80 backdrop-blur-sm px-6 py-3 rounded-lg">
          <p className="text-center text-base text-foreground font-medium">
            Visez et cliquez sur les cibles avant qu'elles disparaissent !
          </p>
          <p className="text-center text-xs text-muted-foreground mt-1">
            © 2025 Safidy Raharijesy - UI/UX Designer, Game Designer
          </p>
        </div>
      </div>

      {/* Modal de Pause */}
      <Dialog open={isPauseMenuOpen} onOpenChange={(open) => {
        if (!open) {
          resumeGame();
        }
      }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-3xl font-bold text-center">PAUSE</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3 mt-4">
            <Button 
              onClick={resumeGame} 
              size="lg" 
              variant="hero" 
              className="w-full"
              aria-label="Reprendre"
            >
              REPRENDRE
            </Button>
            <Button 
              onClick={() => {
                setIsPauseMenuOpen(false);
                setIsPaused(false);
                startGame();
              }} 
              size="lg" 
              variant="hero" 
              className="w-full"
              aria-label="Rejouer"
            >
              REJOUER
            </Button>
            <Button 
              onClick={() => {
                setIsPauseMenuOpen(false);
                setIsPaused(false);
                setGameState('menu');
              }} 
              size="lg" 
              variant="hero" 
              className="w-full"
              aria-label="Revenir à l'accueil"
            >
              REVENIR À L'ACCUEIL
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>;
};
export default VeliranoGame;