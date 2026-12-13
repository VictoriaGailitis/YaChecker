import JSZip from 'jszip';
import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
const pkg=JSON.parse(await readFile('editor/package.json','utf8'));
const zip=new JSZip();
for(const file of ['package.json','extension.cjs','core.cjs','cli.cjs','api.cjs','README.md']){
  zip.file('extension/'+file,await readFile('editor/'+file));
}
zip.file('extension/jszip.cjs',await readFile('node_modules/jszip/dist/jszip.min.js'));
zip.file('extension/jszip-license.md',await readFile('node_modules/jszip/LICENSE.markdown'));
const bundled=createRequire(import.meta.resolve('jszip'));
zip.file('extension/pako-license.md',await readFile(bundled.resolve('pako/LICENSE')));
zip.file('[Content_Types].xml',`<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="json" ContentType="application/json"/>
<Default Extension="cjs" ContentType="application/javascript"/>
<Default Extension="md" ContentType="text/markdown"/>
<Default Extension="vsixmanifest" ContentType="text/xml"/>
</Types>`);
zip.file('extension.vsixmanifest',`<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
<Metadata>
<Identity Language="ru-RU" Id="${pkg.name}" Version="${pkg.version}" Publisher="${pkg.publisher}"/>
<DisplayName>YaChecker</DisplayName><Description xml:space="preserve">${pkg.description}</Description>
<Categories>Linters</Categories><Properties>
<Property Id="Microsoft.VisualStudio.Code.Engine" Value="${pkg.engines.vscode}"/>
<Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace"/>
</Properties></Metadata>
<Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
<Dependencies/><Assets>
<Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
<Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/>
</Assets></PackageManifest>`);
const name='YaChecker-'+pkg.version+'.vsix';
await writeFile(name,await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
await JSZip.loadAsync(await readFile(name),{checkCRC32:true});
console.log(name);
