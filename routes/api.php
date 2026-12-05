<?php
use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\CustomerController;
use App\Http\Controllers\Api\V1\CustomerProductPriceController;
use App\Http\Controllers\Api\V1\ProductController;
use Illuminate\Support\Facades\Route;
Route::prefix('v1')->group(function (): void {
    Route::post('/auth/login',[AuthController::class,'login'])->middleware('throttle:login');
    Route::middleware('auth:sanctum')->group(function (): void {
        Route::get('/auth/me',[AuthController::class,'me']);
        Route::post('/auth/logout',[AuthController::class,'logout']);

        Route::get('/customers',[CustomerController::class,'index'])->middleware('permission:customers.view');
        Route::post('/customers',[CustomerController::class,'store'])->middleware('permission:customers.create');
        Route::get('/customers/{customer}',[CustomerController::class,'show'])->middleware('permission:customers.view');
        Route::patch('/customers/{customer}',[CustomerController::class,'update'])->middleware('permission:customers.update');
        Route::put('/customers/{customer}/product-prices/{product}',[CustomerProductPriceController::class,'upsert'])->middleware('permission:customers.update');

        Route::get('/products',[ProductController::class,'index'])->middleware('permission:products.view');
        Route::post('/products',[ProductController::class,'store'])->middleware('permission:products.create');
        Route::get('/products/{product}',[ProductController::class,'show'])->middleware('permission:products.view');
        Route::patch('/products/{product}',[ProductController::class,'update'])->middleware('permission:products.update');
    });
});