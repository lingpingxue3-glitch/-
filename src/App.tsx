import { useState, useEffect, useRef } from 'react';
import { 
  Camera, 
  Mic, 
  MapPin, 
  Plus, 
  History, 
  Share2, 
  Trash2, 
  Edit3, 
  Search, 
  X, 
  Check, 
  ChevronRight, 
  Bird,
  LogOut,
  LogIn,
  Image as ImageIcon,
  Loader2,
  Download
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  auth, 
  db 
} from '@/src/lib/firebase';
import { 
  onAuthStateChanged, 
  signInWithPopup, 
  GoogleAuthProvider, 
  signOut,
  User as FirebaseUser 
} from 'firebase/auth';
import { 
  collection, 
  addDoc, 
  query, 
  where, 
  onSnapshot, 
  orderBy, 
  deleteDoc, 
  doc, 
  updateDoc,
  getDocFromServer
} from 'firebase/firestore';
import { identifyBirdFromImage, identifyBirdFromAudio, BirdIdentification } from '@/src/lib/gemini';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Toaster } from '@/components/ui/sonner';
import { toast } from 'sonner';
import { format } from 'date-fns';

import domtoimage from 'dom-to-image-more';

// --- Types ---

interface Sighting {
  id: string;
  userId: string;
  birdName: string;
  scientificName?: string;
  description?: string;
  timestamp: string;
  location?: {
    latitude: number;
    longitude: number;
    address: string;
  };
  photos: string[];
  notes?: string;
  tags: string[];
}

// --- Components ---

export default function App() {
  const [user, setUser] = useState<{ uid: string } | null>({ uid: 'guest-user' });
  const [loading, setLoading] = useState(false);
  const [sightings, setSightings] = useState<Sighting[]>([]);
  const [activeTab, setActiveTab] = useState('diary');
  const [isIdentifying, setIsIdentifying] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [mediaRecorder, setMediaRecorder] = useState<MediaRecorder | null>(null);
  
  // New Sighting State
  const [newSighting, setNewSighting] = useState<Partial<Sighting>>({
    birdName: '',
    scientificName: '',
    description: '',
    notes: '',
    photos: [],
    tags: [],
    timestamp: new Date().toISOString()
  });
  const [isNewSightingOpen, setIsNewSightingOpen] = useState(false);
  const [isPosterModalOpen, setIsPosterModalOpen] = useState(false);
  const [currentPosterSighting, setCurrentPosterSighting] = useState<Sighting | null>(null);
  const posterRef = useRef<HTMLDivElement>(null);

  // --- Data ---

  useEffect(() => {
    // Load sightings from localStorage
    const saved = localStorage.getItem('bird_sightings');
    if (saved) {
      try {
        setSightings(JSON.parse(saved));
      } catch (e) {
        console.error("Failed to parse sightings", e);
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    // Save sightings to localStorage whenever they change
    if (!loading) {
      localStorage.setItem('bird_sightings', JSON.stringify(sightings));
    }
  }, [sightings, loading]);

  const handleLogin = () => {
    toast.info("当前为体验模式，无需登录。");
  };

  const handleLogout = () => {
    toast.info("体验模式下无需退出。");
  };

  // --- Identification ---

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsIdentifying(true);
    try {
      const reader = new FileReader();
      reader.onloadend = async () => {
        const base64 = reader.result as string;
        const result = await identifyBirdFromImage(base64);
        
        setNewSighting({
          ...newSighting,
          birdName: result.commonName,
          scientificName: result.scientificName,
          description: result.description,
          photos: [base64],
          timestamp: new Date().toISOString()
        });
        setIsNewSightingOpen(true);
        setIsIdentifying(false);
      };
      reader.readAsDataURL(file);
    } catch (error) {
      console.error("Identification error:", error);
      toast.error("无法从照片中识别鸟类。");
      setIsIdentifying(false);
    }
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];

      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.onstop = async () => {
        const blob = new Blob(chunks, { type: 'audio/webm' });
        setIsIdentifying(true);
        try {
          const reader = new FileReader();
          reader.onloadend = async () => {
            const base64 = reader.result as string;
            const result = await identifyBirdFromAudio(base64, 'audio/webm');
            
            setNewSighting({
              ...newSighting,
              birdName: result.commonName,
              scientificName: result.scientificName,
              description: result.description,
              timestamp: new Date().toISOString()
            });
            setIsNewSightingOpen(true);
            setIsIdentifying(false);
          };
          reader.readAsDataURL(blob);
        } catch (error) {
          console.error("Audio identification error:", error);
          toast.error("无法从音频中识别鸟类。");
          setIsIdentifying(false);
        }
      };

      recorder.start();
      setMediaRecorder(recorder);
      setIsRecording(true);
      
      // Auto-stop after 10 seconds
      setTimeout(() => {
        if (recorder.state === 'recording') {
          recorder.stop();
          setIsRecording(false);
        }
      }, 10000);

    } catch (error) {
      console.error("Mic error:", error);
      toast.error("麦克风访问被拒绝。");
    }
  };

  const stopRecording = () => {
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      mediaRecorder.stop();
      setIsRecording(false);
    }
  };

  // --- CRUD ---

  const saveSighting = async () => {
    if (!newSighting.birdName) return;

    try {
      // If location is already set (manually or by system), use it
      // Otherwise try to get it if it's empty
      let finalLocation = newSighting.location;

      if (!finalLocation?.address) {
        try {
          const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 5000 });
          });
          
          const { latitude, longitude } = pos.coords;
          
          let address = "当前位置";
          try {
            const response = await fetch(
              `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}`,
              { headers: { 'Accept-Language': 'zh' } }
            );
            const data = await response.json();
            address = data.display_name || "未知位置";
          } catch (geoError) {
            console.error("Reverse geocoding failed:", geoError);
          }

          finalLocation = {
            latitude,
            longitude,
            address
          };
        } catch (e) {
          console.warn("Location access denied or timed out", e);
        }
      }

      const sightingToAdd: Sighting = {
        id: Math.random().toString(36).substr(2, 9),
        userId: 'guest-user',
        birdName: newSighting.birdName || '',
        scientificName: newSighting.scientificName,
        description: newSighting.description,
        timestamp: newSighting.timestamp || new Date().toISOString(),
        location: finalLocation,
        photos: newSighting.photos || [],
        notes: newSighting.notes,
        tags: newSighting.tags || []
      };

      setSightings([sightingToAdd, ...sightings]);
      toast.success("记录已保存！");
      setIsNewSightingOpen(false);
      setNewSighting({
        birdName: '',
        scientificName: '',
        description: '',
        notes: '',
        photos: [],
        tags: [],
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      console.error("Save error:", error);
      toast.error("保存记录失败。");
    }
  };

  const deleteSighting = (id: string) => {
    setSightings(sightings.filter(s => s.id !== id));
    toast.success("记录已删除。");
  };

  // --- Sharing ---

  const generatePoster = async (sighting: Sighting) => {
    setCurrentPosterSighting(sighting);
    setIsPosterModalOpen(true);
  };

  const downloadPoster = async () => {
    if (!currentPosterSighting) return;
    const element = document.getElementById(`poster-export-template`);
    if (!element) return;

    try {
      toast.loading("正在生成海报...");
      
      // Use domtoimage with specific options to avoid artifacts
      const dataUrl = await domtoimage.toPng(element, {
        bgcolor: '#fdfcf9',
        width: 1080,
        height: 1920,
        style: {
          transform: 'scale(1)',
          left: 0,
          top: 0
        }
      });
      
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `观鸟海报-${currentPosterSighting.birdName}.png`;
      a.click();
      toast.dismiss();
      toast.success("海报已保存到本地");
    } catch (error) {
      console.error("Poster download error:", error);
      toast.dismiss();
      toast.error("生成海报失败，请重试");
    }
  };

  const shareSighting = async (sighting: Sighting) => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `我发现了一只 ${sighting.birdName}!`,
          text: sighting.notes || `在观鸟笔记本记录了这次发现。`,
          url: window.location.href
        });
      } catch (error) {
        if (error instanceof Error && error.name !== 'AbortError') {
          console.error("Share error:", error);
        }
      }
    } else {
      toast.info("当前环境不支持直接分享，您可以生成海报后手动分享。");
    }
  };

  // --- UI Helpers ---

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen bg-stone-50">
        <Loader2 className="w-8 h-8 animate-spin text-stone-400" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-stone-50 pb-24">
      {/* Header */}
      <header className="sticky top-0 z-10 bg-white/80 backdrop-blur-md border-b border-stone-200 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Bird className="w-6 h-6 text-emerald-600" />
          <span className="font-serif text-xl font-medium text-stone-900">观鸟笔记本</span>
        </div>
        <Button variant="ghost" size="icon" onClick={handleLogout} className="text-stone-500 hover:text-stone-900">
          <LogOut className="w-5 h-5" />
        </Button>
      </header>

      <main className="max-w-2xl mx-auto p-6 space-y-8">
        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <TabsList className="grid w-full grid-cols-2 bg-stone-100 rounded-full p-1 h-12">
            <TabsTrigger value="diary" className="rounded-full data-[state=active]:bg-white data-[state=active]:shadow-sm">
              <History className="w-4 h-4 mr-2" />
              我的日记
            </TabsTrigger>
            <TabsTrigger value="identify" className="rounded-full data-[state=active]:bg-white data-[state=active]:shadow-sm">
              <Search className="w-4 h-4 mr-2" />
              智能识别
            </TabsTrigger>
          </TabsList>

          <TabsContent value="diary" className="mt-8 space-y-6">
            {sightings.length === 0 ? (
              <div className="text-center py-20 space-y-4">
                <div className="w-16 h-16 bg-stone-100 rounded-full flex items-center justify-center mx-auto">
                  <Plus className="w-8 h-8 text-stone-300" />
                </div>
                <p className="text-stone-400 font-medium">暂无记录。开始识别吧！</p>
                <Button variant="outline" onClick={() => setActiveTab('identify')} className="rounded-full">
                  前往识别
                </Button>
              </div>
            ) : (
              sightings.map((sighting) => (
                <motion.div
                  key={sighting.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                >
                  <Card className="overflow-hidden border-none shadow-sm hover:shadow-md transition-shadow bg-white rounded-3xl">
                    {sighting.photos?.[0] && (
                      <div className="aspect-video w-full overflow-hidden">
                        <img 
                          src={sighting.photos[0]} 
                          alt={sighting.birdName} 
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                      </div>
                    )}
                    <CardHeader className="pb-2">
                      <div className="flex justify-between items-start">
                        <div>
                          <CardTitle className="text-2xl font-serif text-stone-900">{sighting.birdName}</CardTitle>
                          <CardDescription className="italic text-stone-500 font-serif">{sighting.scientificName}</CardDescription>
                        </div>
                        <Badge variant="secondary" className="bg-stone-100 text-stone-600 border-none font-sans text-[10px] uppercase tracking-wider">
                          {format(new Date(sighting.timestamp), 'yyyy.MM.dd')}
                        </Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {sighting.description && (
                        <div className="p-3 bg-stone-50 rounded-xl border border-stone-100">
                          <p className="text-xs text-stone-400 uppercase tracking-widest mb-1 font-sans font-semibold">特征描述</p>
                          <p className="text-sm text-stone-600 leading-relaxed font-serif">{sighting.description}</p>
                        </div>
                      )}
                      {sighting.notes && (
                        <p className="text-stone-600 leading-relaxed font-serif">{sighting.notes}</p>
                      )}
                      <div className="flex items-center gap-1 text-stone-400 text-xs font-sans">
                        <MapPin className="size-3" />
                        <span>{sighting.location?.address || '位置信息不可用'}</span>
                      </div>
                    </CardContent>
                    <CardFooter className="pt-0 flex justify-between border-t border-stone-50 mt-2">
                      <div className="flex gap-2">
                        <Button variant="ghost" size="sm" onClick={() => generatePoster(sighting)} className="text-stone-500 hover:text-emerald-700">
                          <ImageIcon className="size-4 mr-2" />
                          生成海报
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => shareSighting(sighting)} className="text-stone-500 hover:text-emerald-700">
                          <Share2 className="size-4 mr-2" />
                          分享
                        </Button>
                      </div>
                      <Button variant="ghost" size="sm" onClick={() => deleteSighting(sighting.id)} className="text-stone-300 hover:text-red-400">
                        <Trash2 className="size-4" />
                      </Button>
                    </CardFooter>
                  </Card>
                </motion.div>
              ))
            )}
          </TabsContent>

          <TabsContent value="identify" className="mt-8 space-y-8">
            <div className="grid grid-cols-1 gap-6">
              <Card className="bg-emerald-600 text-white border-none shadow-xl rounded-3xl overflow-hidden relative group">
                <CardHeader className="relative z-10">
                  <CardTitle className="text-2xl font-serif">照片识别</CardTitle>
                  <CardDescription className="text-emerald-100">拍摄照片或上传图片进行识别。</CardDescription>
                </CardHeader>
                <CardContent className="relative z-10 pb-8">
                  <div className="flex justify-center">
                    <label className="cursor-pointer w-full">
                      <div className="w-full h-40 border-2 border-dashed border-emerald-400/50 rounded-2xl flex flex-col items-center justify-center hover:bg-emerald-500/50 transition-colors">
                        {isIdentifying ? (
                          <Loader2 className="w-10 h-10 animate-spin" />
                        ) : (
                          <>
                            <Camera className="w-12 h-12 mb-2" />
                            <span className="font-medium">拍摄或上传</span>
                          </>
                        )}
                      </div>
                      <input 
                        type="file" 
                        accept="image/*" 
                        className="hidden" 
                        onChange={handlePhotoUpload} 
                        disabled={isIdentifying}
                      />
                    </label>
                  </div>
                </CardContent>
                <div className="absolute top-0 right-0 -mr-8 -mt-8 w-40 h-40 bg-emerald-500/30 rounded-full blur-3xl" />
              </Card>

              <Card className="bg-stone-900 text-white border-none shadow-xl rounded-3xl overflow-hidden relative">
                <CardHeader className="relative z-10">
                  <CardTitle className="text-2xl font-serif">声音识别</CardTitle>
                  <CardDescription className="text-stone-400">录制鸟鸣声进行识别。</CardDescription>
                </CardHeader>
                <CardContent className="relative z-10 pb-8">
                  <div className="flex flex-col items-center gap-4">
                    <Button 
                      onClick={isRecording ? stopRecording : startRecording}
                      disabled={isIdentifying}
                      className={`w-24 h-24 rounded-full transition-all duration-300 ${
                        isRecording 
                          ? 'bg-red-500 hover:bg-red-600 animate-pulse scale-110' 
                          : 'bg-stone-800 hover:bg-stone-700'
                      }`}
                    >
                      {isIdentifying ? (
                        <Loader2 className="w-10 h-10 animate-spin" />
                      ) : (
                        <Mic className={`w-10 h-10 ${isRecording ? 'text-white' : 'text-emerald-500'}`} />
                      )}
                    </Button>
                    <span className="text-sm font-medium text-stone-400">
                      {isRecording ? '正在录音... (最长10秒)' : '点击开始录音'}
                    </span>
                  </div>
                </CardContent>
                <div className="absolute bottom-0 left-0 -ml-8 -mb-8 w-40 h-40 bg-emerald-500/10 rounded-full blur-3xl" />
              </Card>
            </div>
          </TabsContent>
        </Tabs>
      </main>

      {/* Floating Action Button for Manual Entry */}
      <div className="fixed bottom-8 right-8">
        <Dialog open={isNewSightingOpen} onOpenChange={setIsNewSightingOpen}>
          <DialogTrigger render={<Button size="icon" className="w-14 h-14 rounded-full bg-emerald-600 hover:bg-emerald-700 shadow-lg" />}>
            <Plus className="w-8 h-8" />
          </DialogTrigger>
          <DialogContent className="sm:max-w-[425px] rounded-3xl">
            <DialogHeader>
              <DialogTitle className="font-serif text-2xl">新记录</DialogTitle>
              <DialogDescription>
                记录您的观鸟细节。
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label htmlFor="name">鸟类名称</Label>
                <Input 
                  id="name" 
                  value={newSighting.birdName} 
                  onChange={(e) => setNewSighting({...newSighting, birdName: e.target.value})}
                  placeholder="例如：欧亚鸲"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="scientific">学名</Label>
                <Input 
                  id="scientific" 
                  value={newSighting.scientificName} 
                  onChange={(e) => setNewSighting({...newSighting, scientificName: e.target.value})}
                  placeholder="例如：Erithacus rubecula"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="notes">笔记与观察</Label>
                <Textarea 
                  id="notes" 
                  value={newSighting.notes} 
                  onChange={(e) => setNewSighting({...newSighting, notes: e.target.value})}
                  placeholder="你看到了什么？它的行为如何？"
                  className="h-24"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="location">地点 (可选)</Label>
                <Input 
                  id="location" 
                  value={newSighting.location?.address || ''} 
                  onChange={(e) => setNewSighting({
                    ...newSighting, 
                    location: { ...newSighting.location, address: e.target.value, latitude: 0, longitude: 0 }
                  })}
                  placeholder="手动输入地点，留空则自动调取"
                />
              </div>
            </div>
            <DialogFooter>
              <Button onClick={saveSighting} className="w-full bg-emerald-600 hover:bg-emerald-700 rounded-full">
                保存到日记
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {/* Poster Preview Modal */}
      <Dialog open={isPosterModalOpen} onOpenChange={setIsPosterModalOpen}>
        <DialogContent className="sm:max-w-[500px] p-0 bg-transparent border-none shadow-none overflow-y-auto max-h-[95vh] scrollbar-hide">
          <div className="flex flex-col items-center gap-6 py-10">
            {currentPosterSighting && (
              <div 
                id="poster-template"
                className="w-[360px] min-h-[640px] bg-[#fdfcf9] flex flex-col relative overflow-hidden rounded-sm"
                style={{ fontFamily: '"Cormorant Garamond", serif' }}
              >
                {/* Header: App Brand */}
                <div className="px-8 pt-10 pb-4 flex items-center justify-between" style={{ borderBottom: '1px solid #f5f5f4' }}>
                  <div className="flex items-center gap-2">
                    <Bird className="size-4 text-emerald-600" />
                    <span className="text-[10px] uppercase tracking-[0.3em] text-stone-500 font-sans font-bold">观鸟笔记本</span>
                  </div>
                  <p className="text-[8px] text-stone-300 font-sans tracking-widest uppercase">Digital Archive No. {Math.floor(Math.random() * 10000)}</p>
                </div>

                <div className="flex-grow flex flex-col">
                  {/* Section 1: Bird Identity */}
                  <div className="px-8 pt-8 pb-4 space-y-4">
                    <div className="space-y-1">
                      <h1 className="text-4xl font-medium text-stone-900 leading-tight">{currentPosterSighting.birdName}</h1>
                      <p className="italic text-stone-400 text-lg font-light">{currentPosterSighting.scientificName}</p>
                    </div>
                  </div>

                  {/* Section 2: Metadata (Time and Location) - Moved up */}
                  <div className="px-8 pb-6 flex gap-6">
                    <div className="space-y-1">
                      <p className="text-[8px] uppercase tracking-[0.2em] text-stone-400 font-sans">Date of Record</p>
                      <p className="text-sm text-stone-800">{format(new Date(currentPosterSighting.timestamp), 'yyyy.MM.dd')}</p>
                    </div>
                    {currentPosterSighting.location?.address && (
                      <div className="space-y-1">
                        <p className="text-[8px] uppercase tracking-[0.2em] text-stone-400 font-sans">Location</p>
                        <p className="text-[10px] text-stone-600 leading-tight">{currentPosterSighting.location.address}</p>
                      </div>
                    )}
                  </div>

                  {/* Section 3: Photo */}
                  {currentPosterSighting.photos?.[0] && (
                    <div className="px-8 pb-8">
                      <div className="relative">
                        <div className="aspect-[4/5] w-full rounded-sm overflow-hidden">
                          <img src={currentPosterSighting.photos[0]} className="w-full h-full object-cover" crossOrigin="anonymous" />
                        </div>
                        <div className="absolute -bottom-1 -right-1 w-6 h-6" style={{ borderRight: '1px solid #e7e5e4', borderBottom: '1px solid #e7e5e4' }} />
                      </div>
                    </div>
                  )}

                  {/* Section 4: Details & Observations - Reordered */}
                  <div className="px-8 pb-10 space-y-8 flex-grow">
                    {currentPosterSighting.notes && (
                      <div className="space-y-2">
                        <p className="text-[8px] uppercase tracking-[0.2em] text-stone-400 font-sans font-semibold">Field Observations</p>
                        <p className="leading-relaxed text-sm text-stone-800 font-medium">
                          “{currentPosterSighting.notes}”
                        </p>
                      </div>
                    )}

                    {currentPosterSighting.description && (
                      <div className="space-y-2">
                        <p className="text-[8px] uppercase tracking-[0.2em] text-stone-400 font-sans font-semibold">Characteristics</p>
                        <p className="leading-relaxed text-xs text-stone-600 text-justify italic">
                          {currentPosterSighting.description}
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Footer: Brand Journal */}
                <div className="p-8 mt-auto bg-stone-50/30" style={{ borderTop: '1px solid #f5f5f4' }}>
                  <div className="flex justify-center opacity-10">
                    <p className="text-[6px] uppercase tracking-[0.8em] font-sans">BirdWatch Notebook Digital Journal</p>
                  </div>
                </div>
              </div>
            )}
            
            {/* Sticky-like Footer for Buttons */}
            <div className="flex gap-4 pb-4">
              <Button onClick={() => setIsPosterModalOpen(false)} variant="outline" className="rounded-full px-8 bg-white/20 text-white border-white/40 hover:bg-white/40 backdrop-blur-sm">
                返回
              </Button>
              <Button onClick={downloadPoster} className="rounded-full px-8 bg-emerald-600 hover:bg-emerald-700 text-white shadow-xl ring-4 ring-emerald-600/20">
                <Download className="size-4 mr-2" />
                保存海报到本地
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Hidden Poster Template for Export - Fixed 9:16 Ratio and simplified CSS to avoid artifacts */}
      <div className="fixed -left-[9999px] top-0 overflow-hidden pointer-events-none">
        {currentPosterSighting && (
          <div 
            id="poster-export-template"
            style={{
              width: '1080px',
              height: '1920px',
              backgroundColor: '#fdfcf9',
              display: 'flex',
              flexDirection: 'column',
              fontFamily: '"Cormorant Garamond", serif',
              position: 'relative',
              color: '#1c1917',
              border: 'none',
              outline: 'none',
              boxShadow: 'none',
              overflow: 'hidden'
            }}
          >
            {/* Reset all child elements to have no borders or outlines */}
            <style dangerouslySetInnerHTML={{ __html: `
              #poster-export-template * { 
                border: none !important; 
                outline: none !important; 
                box-shadow: none !important; 
                box-sizing: border-box !important;
                -webkit-print-color-adjust: exact;
              }
            `}} />

            {/* Header: App Brand */}
            <div style={{ padding: '80px 120px 40px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center' }}>
                <Bird style={{ width: '40px', height: '40px', color: '#059669', marginRight: '16px' }} />
                <span style={{ fontSize: '24px', textTransform: 'uppercase', letterSpacing: '0.3em', color: '#78716c', fontWeight: 'bold', fontFamily: 'sans-serif' }}>观鸟笔记本</span>
              </div>
              <p style={{ fontSize: '18px', color: '#d6d3d1', fontFamily: 'sans-serif', letterSpacing: '0.2em', textTransform: 'uppercase', margin: 0 }}>Digital Archive No. {Math.floor(Math.random() * 10000)}</p>
            </div>

            {/* Main Content Area */}
            <div style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', padding: '0 120px', overflow: 'hidden' }}>
              {/* Section 1: Bird Identity */}
              <div style={{ marginBottom: '40px', flexShrink: 0 }}>
                <h1 style={{ fontSize: '120px', fontWeight: '500', color: '#1c1917', lineHeight: '1.1', margin: '0 0 8px 0' }}>{currentPosterSighting.birdName}</h1>
                <p style={{ fontSize: '48px', fontStyle: 'italic', color: '#a8a29e', fontWeight: '300', margin: 0 }}>{currentPosterSighting.scientificName}</p>
              </div>

              {/* Section 2: Metadata (Time and Location) - Moved up */}
              <div style={{ marginBottom: '60px', display: 'flex', gap: '80px', flexShrink: 0 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <p style={{ fontSize: '18px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#a8a29e', fontWeight: 'bold', fontFamily: 'sans-serif', margin: 0 }}>Date of Record</p>
                  <p style={{ fontSize: '36px', color: '#1c1917', margin: 0 }}>{format(new Date(currentPosterSighting.timestamp), 'yyyy.MM.dd')}</p>
                </div>
                {currentPosterSighting.location?.address && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <p style={{ fontSize: '18px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#a8a29e', fontWeight: 'bold', fontFamily: 'sans-serif', margin: 0 }}>Location</p>
                    <p style={{ fontSize: '28px', color: '#44403c', lineHeight: '1.3', margin: 0 }}>{currentPosterSighting.location.address}</p>
                  </div>
                )}
              </div>

              {/* Image: Flexible height to allow text to fit */}
              {currentPosterSighting.photos?.[0] && (
                <div style={{ 
                  width: '100%', 
                  flexGrow: 1, 
                  flexShrink: 1, 
                  minHeight: '400px',
                  maxHeight: '900px',
                  borderRadius: '4px', 
                  overflow: 'hidden', 
                  backgroundColor: '#f5f5f4',
                  marginBottom: '60px'
                }}>
                  <img src={currentPosterSighting.photos[0]} style={{ width: '100%', height: '100%', objectFit: 'cover' }} crossOrigin="anonymous" />
                </div>
              )}

              {/* Section 3: Observations & Details - Reordered */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '60px', flexShrink: 0, paddingBottom: '40px' }}>
                {currentPosterSighting.notes && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <p style={{ fontSize: '18px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#a8a29e', fontWeight: 'bold', fontFamily: 'sans-serif', margin: 0 }}>Field Observations</p>
                    <p style={{ fontSize: '40px', lineHeight: '1.5', color: '#1c1917', fontWeight: '500', margin: 0 }}>
                      “{currentPosterSighting.notes}”
                    </p>
                  </div>
                )}

                {currentPosterSighting.description && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <p style={{ fontSize: '18px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#a8a29e', fontWeight: 'bold', fontFamily: 'sans-serif', margin: 0 }}>Characteristics</p>
                    <p style={{ fontSize: '32px', lineHeight: '1.6', color: '#44403c', textAlign: 'justify', fontStyle: 'italic', margin: 0 }}>
                      {currentPosterSighting.description}
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Footer: Brand Journal */}
            <div style={{ padding: '40px 120px 80px', flexShrink: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'center', opacity: 0.1 }}>
                <p style={{ fontSize: '14px', textTransform: 'uppercase', letterSpacing: '0.8em', fontWeight: 'bold', fontFamily: 'sans-serif', margin: 0 }}>BirdWatch Notebook Digital Journal</p>
              </div>
            </div>
          </div>
        )}
      </div>

      <Toaster position="top-center" />
    </div>
  );
}
