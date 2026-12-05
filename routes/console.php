<?php
use Illuminate\Support\Facades\Artisan;
Artisan::command('aquanic:about',function(){ $this->info('Aquanic ERP backend foundation'); })->purpose('Display Aquanic ERP application information');