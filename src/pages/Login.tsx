import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { supabase } from '../supabase';
import { useLocaleNavigate } from '../i18n/useLocaleNavigate';
import { LogIn, Mail, Lock, Loader2 } from 'lucide-react';
import { Button, Container, GlassPanel } from '../design-system';
import { fadeUpVariants } from '../design-system/motion';
import logo from '../assets/brandLogo';

export default function Login() {
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const navigate = useLocaleNavigate();

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const normalizedEmail = email.trim().toLowerCase();
      if (isSignUp) {
        if (password.length < 6) {
          throw new Error('Password must be at least 6 characters long.');
        }

        const res = await fetch('/api/auth/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: normalizedEmail, password }),
        });

        let payload: { success?: boolean; error?: string; fallbackToClient?: boolean; code?: string } = {};
        try {
          payload = (await res.json()) as typeof payload;
        } catch {
          payload = {};
        }

        if (res.ok && payload.success) {
          const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
            email: normalizedEmail,
            password,
          });
          if (!signInError && signInData.user) {
            navigate('/profile');
            return;
          }
          setIsSignUp(false);
          setSuccess('Account created. You can now sign in with your email and password.');
          return;
        }

        if (res.status === 503 && payload.fallbackToClient) {
          const { data, error: signUpError } = await supabase.auth.signUp({
            email: normalizedEmail,
            password,
          });
          if (signUpError) {
            if (/rate limit/i.test(signUpError.message)) {
              throw new Error('Account signup is temporarily rate-limited. Please try again shortly or sign in with Google.');
            }
            throw signUpError;
          }
          if (data.session && data.user) {
            navigate('/profile');
            return;
          }
          if (data.user) {
            setSuccess('Account created. Check your email to confirm your address.');
            return;
          }
        }

        throw new Error(payload.error || 'Sign up failed');
      } else {
        const { data, error: loginError } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });
        if (loginError) throw loginError;
        if (data.user) navigate('/profile');
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : isSignUp ? 'Sign up failed' : 'Sign in failed';
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    try {
      await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/profile` },
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed');
    }
  };

  return (
    <div className="min-h-screen bg-navy-950 relative overflow-hidden flex items-center justify-center py-12 px-4">
      <div className="absolute inset-0 bg-scientific-grid opacity-20 pointer-events-none" aria-hidden />
      <div className="absolute inset-0 bg-gradient-glow opacity-60 pointer-events-none" aria-hidden />

      <Container size="narrow" className="relative z-10 w-full max-w-md">
        <motion.div variants={fadeUpVariants()} initial="hidden" animate="visible">
        <GlassPanel variant="dark" padding="lg" className="shadow-glow">
          <div className="text-center mb-8">
            <img src={logo} alt="Research Peptides EU" className="h-12 w-auto mx-auto mb-6 drop-shadow-[0_4px_20px_rgba(45,181,163,0.4)]" width={52} height={52} />
            <h1 className="font-display font-bold text-2xl text-white mb-2">
              {isSignUp ? 'Create researcher account' : 'Welcome back'}
            </h1>
            <p className="text-silver-400 text-sm">
              {isSignUp
                ? 'Join Research Peptides EU for order tracking and wishlists.'
                : 'Sign in to manage orders and laboratory supplies.'}
            </p>
          </div>

          <AnimatePresence>
            {error ? (
              <motion.div
                key="login-error"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="mb-4 p-3 rounded-xl bg-error/15 border border-error/30 text-sm text-red-200"
                role="alert"
              >
                {error}
              </motion.div>
            ) : null}
            {success ? (
              <motion.div
                key="login-success"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="mb-4 p-3 rounded-xl bg-success/15 border border-success/30 text-sm text-emerald-200"
                role="status"
              >
                {success}
              </motion.div>
            ) : null}
          </AnimatePresence>

          <form className="space-y-4" onSubmit={handleAuth}>
            <div>
              <label htmlFor="login-email" className="text-caption text-brand-300 block mb-2">
                Email
              </label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-silver-400" aria-hidden />
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-10 pr-4 py-3 rounded-xl bg-white/10 border border-white/15 text-white placeholder:text-silver-400 focus:outline-none focus:ring-2 focus:ring-brand-400"
                  placeholder="name@lab.eu"
                />
              </div>
            </div>
            <div>
              <label htmlFor="login-password" className="text-caption text-brand-300 block mb-2">
                Password
              </label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-silver-400" aria-hidden />
                <input
                  id="login-password"
                  type="password"
                  autoComplete={isSignUp ? 'new-password' : 'current-password'}
                  minLength={isSignUp ? 6 : undefined}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-10 pr-4 py-3 rounded-xl bg-white/10 border border-white/15 text-white focus:outline-none focus:ring-2 focus:ring-brand-400"
                />
              </div>
              {isSignUp ? (
                <p className="mt-1.5 text-xs text-silver-400">Minimum 6 characters</p>
              ) : null}
            </div>

            <Button type="submit" fullWidth size="lg" disabled={loading} className="gap-2">
              {loading ? (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
              ) : (
                <>
                  <LogIn className="h-5 w-5" aria-hidden />
                  {isSignUp ? 'Create account' : 'Sign in'}
                </>
              )}
            </Button>
          </form>

          <p className="text-center mt-6">
            <button
              type="button"
              onClick={() => {
                setIsSignUp((prev) => !prev);
                setError(null);
                setSuccess(null);
              }}
              className="text-sm font-semibold text-brand-300 hover:text-white transition-colors"
            >
              {isSignUp ? 'Already have an account? Sign in' : "Don't have an account? Sign up"}
            </button>
          </p>

          <div className="relative my-8">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-white/10" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="px-2 bg-transparent text-silver-400">Or continue with</span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleGoogleLogin}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl border border-white/15 bg-white/5 text-sm font-semibold text-white hover:bg-white/10 transition-colors"
          >
            <img
              className="h-5 w-5"
              src="https://www.svgrepo.com/show/355037/google.svg"
              alt=""
            />
            Google
          </button>
        </GlassPanel>
        </motion.div>
      </Container>
    </div>
  );
}
