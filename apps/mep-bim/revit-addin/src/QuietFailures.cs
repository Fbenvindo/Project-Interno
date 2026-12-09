using System.Collections.Generic;
using Autodesk.Revit.DB;

namespace SmartEasyBIM.Revit
{
    /// <summary>
    /// Avisos do Revit durante a leitura (ex.: "restrições entre a geometria podem se comportar de
    /// forma imprevisível" ao trocar o tipo da família): aceitos sem abrir janela, guardados para o
    /// resumo no fim. Nada é gravado na família (a leitura é desfeita no fim).
    /// </summary>
    internal sealed class QuietFailures : IFailuresPreprocessor
    {
        private readonly ICollection<string> _sink;
        private QuietFailures(ICollection<string> sink) { _sink = sink; }

        public FailureProcessingResult PreprocessFailures(FailuresAccessor a)
        {
            var errors = false;
            foreach (var f in a.GetFailureMessages())
            {
                var text = f.GetDescriptionText();
                if (f.GetSeverity() == FailureSeverity.Warning)
                {
                    if (_sink != null && !string.IsNullOrWhiteSpace(text) && !_sink.Contains(text)) _sink.Add(text);
                    a.DeleteWarning(f);
                }
                else if (f.HasResolutions())
                {
                    _sink?.Add("Resolvido automaticamente: " + text);
                    a.ResolveFailure(f);
                    errors = true;
                }
                else
                {
                    _sink?.Add("Erro (tipo não lido): " + text);
                    return FailureProcessingResult.ProceedWithRollBack;
                }
            }
            return errors ? FailureProcessingResult.ProceedWithCommit : FailureProcessingResult.Continue;
        }

        /// <summary>Aplica à transação: avisos sem janela (e sem a janela de erro do Revit).</summary>
        public static void Apply(Transaction tx, ICollection<string> sink = null)
        {
            var o = tx.GetFailureHandlingOptions();
            o.SetFailuresPreprocessor(new QuietFailures(sink));
            o.SetForcedModalHandling(false);
            o.SetClearAfterRollback(true);
            tx.SetFailureHandlingOptions(o);
        }
    }
}
