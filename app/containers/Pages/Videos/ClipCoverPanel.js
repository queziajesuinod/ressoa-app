import React, { useState, useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import Button from '@mui/material/Button';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Grid from '@mui/material/Grid';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import CircularProgress from '@mui/material/CircularProgress';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import UploadIcon from '@mui/icons-material/Upload';
import DeleteIcon from '@mui/icons-material/Delete';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ImageIcon from '@mui/icons-material/Image';
import {
  suggestClipCovers, setClipCoverFrame, uploadClipCover, deleteClipCover, clipCoverUrl,
} from '../../../utils/youtubeClient';

// Capa do Reels (Fase 17): sugestões de frames do corte (compostos no 9:16) + upload.
function ClipCoverPanel({
  clip, plan, notify,
}) {
  const clipId = clip && clip.id;
  const hasSource = clip && clip.video && clip.video.hasSource;
  const fileRef = useRef(null);
  const [hasCover, setHasCover] = useState(Boolean(clip && clip.coverPath));
  const [coverVersion, setCoverVersion] = useState((clip && clip.coverUpdatedAt) || null);
  const [candidates, setCandidates] = useState([]);
  const [suggesting, setSuggesting] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setHasCover(Boolean(clip && clip.coverPath));
    setCoverVersion((clip && clip.coverUpdatedAt) || null);
    setCandidates([]);
  }, [clipId]);

  const bump = () => { setHasCover(true); setCoverVersion(Date.now()); };

  const handleSuggest = async () => {
    setSuggesting(true);
    try {
      const data = await suggestClipCovers(clipId, plan);
      setCandidates(data.covers || []);
      if (!(data.covers || []).length) notify('Nenhuma capa sugerida.', 'info');
    } catch (err) { notify(err.message, 'error'); } finally { setSuggesting(false); }
  };

  const pick = async (cand) => {
    setBusy(true);
    try {
      await setClipCoverFrame(clipId, cand.atSeconds, plan);
      bump();
      notify('Capa definida.');
    } catch (err) { notify(err.message, 'error'); } finally { setBusy(false); }
  };

  const handleUpload = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      await uploadClipCover(clipId, file);
      bump();
      setCandidates([]);
      notify('Capa enviada.');
    } catch (err) { notify(err.message, 'error'); } finally { setBusy(false); }
  };

  const handleRemove = async () => {
    setBusy(true);
    try {
      await deleteClipCover(clipId);
      setHasCover(false); setCoverVersion(null);
      notify('Capa removida.');
    } catch (err) { notify(err.message, 'error'); } finally { setBusy(false); }
  };

  const thumbSx = {
    width: '100%',
    aspectRatio: '9 / 16',
    borderRadius: 2,
    overflow: 'hidden',
    bgcolor: '#000',
    display: 'block',
    objectFit: 'cover',
    border: '1px solid',
    borderColor: 'divider',
  };

  return (
    <Stack spacing={2}>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={handleUpload} />

      <Stack direction="row" spacing={2} alignItems="flex-start" sx={{ flexWrap: 'wrap' }}>
        {/* Capa atual */}
        <Box sx={{ width: 132 }}>
          {hasCover ? (
            <Box sx={{ position: 'relative' }}>
              <Box component="img" src={clipCoverUrl(clipId, coverVersion)} alt="Capa do recorte" sx={thumbSx} />
              <Tooltip title="Remover capa">
                <span>
                  <IconButton
                    size="small"
                    color="error"
                    onClick={handleRemove}
                    disabled={busy}
                    sx={{
                      position: 'absolute', top: 4, right: 4, bgcolor: 'rgba(0,0,0,.55)', color: '#fff', '&:hover': { bgcolor: 'rgba(0,0,0,.75)' },
                    }}
                  >
                    <DeleteIcon fontSize="small" />
                  </IconButton>
                </span>
              </Tooltip>
              <Stack direction="row" alignItems="center" spacing={0.5} sx={{ mt: 0.5, color: 'success.main' }}>
                <CheckCircleIcon sx={{ fontSize: 15 }} />
                <Typography variant="caption">Capa definida</Typography>
              </Stack>
            </Box>
          ) : (
            <Box sx={{
              ...thumbSx, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', bgcolor: 'action.hover', color: 'text.disabled', gap: 0.5,
            }}
            >
              <ImageIcon />
              <Typography variant="caption" color="textSecondary" sx={{ px: 1, textAlign: 'center' }}>Sem capa</Typography>
            </Box>
          )}
        </Box>

        {/* Ações */}
        <Box sx={{ flex: 1, minWidth: 200 }}>
          <Typography variant="body2" color="textSecondary" sx={{ mb: 1.25 }}>
            A capa é a “thumbnail” do Reels. Gere sugestões a partir do próprio corte (já no
            enquadramento 9:16) ou envie a sua imagem.
          </Typography>
          <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
            <Button
              variant="contained"
              startIcon={suggesting ? <CircularProgress size={16} color="inherit" /> : <AutoAwesomeIcon />}
              onClick={handleSuggest}
              disabled={suggesting || busy || !hasSource}
            >
              {suggesting ? 'Gerando…' : 'Sugerir capas'}
            </Button>
            <Button variant="outlined" startIcon={<UploadIcon />} onClick={() => fileRef.current && fileRef.current.click()} disabled={busy}>
              Enviar capa
            </Button>
          </Stack>
          {!hasSource ? (
            <Typography variant="caption" color="textSecondary" sx={{ display: 'block', mt: 1 }}>
              Sugestões automáticas exigem o vídeo no servidor — mas você pode enviar sua capa.
            </Typography>
          ) : null}
        </Box>
      </Stack>

      {/* Candidatas */}
      {candidates.length ? (
        <Box>
          <Typography variant="caption" color="textSecondary">Escolha uma capa (clique para aplicar):</Typography>
          <Grid container spacing={1.5} sx={{ mt: 0.25 }}>
            {candidates.map((c) => (
              <Grid item xs={4} sm={3} key={c.atSeconds}>
                <Box
                  onClick={() => !busy && pick(c)}
                  sx={{
                    position: 'relative',
                    cursor: busy ? 'default' : 'pointer',
                    borderRadius: 2,
                    overflow: 'hidden',
                    border: '2px solid transparent',
                    transition: 'border-color .12s ease, transform .12s ease',
                    '&:hover': { borderColor: 'primary.main', transform: 'translateY(-2px)' },
                  }}
                >
                  <Box component="img" src={c.image} alt="Sugestão de capa" sx={{ ...thumbSx, border: 'none' }} />
                </Box>
              </Grid>
            ))}
          </Grid>
        </Box>
      ) : null}
    </Stack>
  );
}

ClipCoverPanel.propTypes = {
  clip: PropTypes.object.isRequired,
  plan: PropTypes.object,
  notify: PropTypes.func.isRequired,
};
ClipCoverPanel.defaultProps = { plan: null };

export default ClipCoverPanel;
